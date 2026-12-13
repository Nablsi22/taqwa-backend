-- ═══════════════════════════════════════════════════════════════════════════
-- Migration: points_floor_at_zero
-- Date:      2026-12-13
--
-- Purpose
--   A student's balance in the ACTIVE course never goes below zero.
--
--   The balance is walked in chronological order (created_at, id) and
--   clamped at zero after every entry:
--       balance := GREATEST(0, balance + amount)
--   So a deduction that would push the balance below zero only takes it to
--   zero, and every point earned afterwards counts from zero.
--     e.g. -24 then +3  →  before: -21   after: +3
--
--   A «REDEMPTION» row (scripts/reset-student-balance.ts — a gift that
--   zeroes the balance) resets the walk to zero, which is exactly what it
--   meant when it was written.
--
-- How (no existing row is changed)
--   The ledger stays exactly as recorded. Per (student, active course) the
--   database keeps ONE extra row,
--       source_type = 'FLOOR_ADJUST', awarded_by = 'SYSTEM'
--   whose amount = clamped balance − raw sum (always ≥ 0). Every existing
--   SUM(amount) — balance, leaderboard, ranking, rank, statistics, the frozen
--   student APK — therefore already returns the floored balance with no code
--   change. The row is created, updated or removed automatically.
--
--   An AFTER trigger on points_log re-computes the student's row whenever any
--   entry of his is inserted, deleted, or has its amount/date changed, inside
--   the same transaction, from every code path (app, scripts, admin).
--
--   Closed courses are an archive and are never touched: only a course with
--   is_active = true is reconciled.
--
-- Rollback (complete, leaves the ledger as it was before this migration)
--   BEGIN;
--   DROP TRIGGER IF EXISTS "points_log_floor_at_zero" ON "points_log";
--   DELETE FROM "points_log" WHERE "source_type" = 'FLOOR_ADJUST';
--   DROP FUNCTION IF EXISTS points_floor_trigger();
--   DROP FUNCTION IF EXISTS points_floor_reconcile(TEXT, INTEGER);
--   COMMIT;
--
-- Safety contract
--   • Idempotent: CREATE OR REPLACE / DROP … IF EXISTS; re-running the
--     backfill produces the same rows.
--   • Only rows with source_type = 'FLOOR_ADJUST' are ever inserted, updated
--     or deleted by this migration and its trigger.
--   • One transaction: any failure leaves the database untouched.
-- ═══════════════════════════════════════════════════════════════════════════

BEGIN;

CREATE OR REPLACE FUNCTION points_floor_reconcile(p_student TEXT, p_term INTEGER)
RETURNS VOID AS $$
DECLARE
  r          RECORD;
  v_raw      NUMERIC := 0;
  v_bal      NUMERIC := 0;
  v_adj      NUMERIC;
  v_existing TEXT;
  v_category TEXT;
BEGIN
  IF p_student IS NULL OR p_term IS NULL THEN
    RETURN;
  END IF;
  -- Closed courses are frozen.
  IF NOT EXISTS (SELECT 1 FROM "terms" WHERE "id" = p_term AND "is_active") THEN
    RETURN;
  END IF;

  -- One reconcile at a time per student and course.
  PERFORM pg_advisory_xact_lock(hashtext('points_floor:' || p_student || ':' || p_term));

  FOR r IN
    SELECT "amount", "source_type"
      FROM "points_log"
     WHERE "student_id" = p_student
       AND "term_id" = p_term
       AND "source_type" IS DISTINCT FROM 'FLOOR_ADJUST'
     ORDER BY "created_at", "id"
  LOOP
    v_raw := v_raw + r."amount";
    IF r."source_type" = 'REDEMPTION' THEN
      v_bal := 0;
    ELSE
      v_bal := GREATEST(0, v_bal + r."amount");
    END IF;
  END LOOP;

  v_adj := GREATEST(0, v_bal - v_raw);

  SELECT "id" INTO v_existing
    FROM "points_log"
   WHERE "student_id" = p_student
     AND "term_id" = p_term
     AND "source_type" = 'FLOOR_ADJUST'
   ORDER BY "created_at", "id"
   LIMIT 1;

  -- Never more than one adjustment row per student and course.
  IF v_existing IS NOT NULL THEN
    DELETE FROM "points_log"
     WHERE "student_id" = p_student
       AND "term_id" = p_term
       AND "source_type" = 'FLOOR_ADJUST'
       AND "id" <> v_existing;
  END IF;

  IF v_adj = 0 THEN
    IF v_existing IS NOT NULL THEN
      DELETE FROM "points_log" WHERE "id" = v_existing;
    END IF;
    RETURN;
  END IF;

  IF v_existing IS NOT NULL THEN
    UPDATE "points_log"
       SET "amount" = v_adj
     WHERE "id" = v_existing
       AND "amount" IS DISTINCT FROM v_adj;
    RETURN;
  END IF;

  SELECT "id" INTO v_category
    FROM "point_categories"
   WHERE "type" = 'EARN' AND "is_active"
   ORDER BY "created_at"
   LIMIT 1;
  IF v_category IS NULL THEN
    SELECT "id" INTO v_category FROM "point_categories" ORDER BY "created_at" LIMIT 1;
  END IF;
  IF v_category IS NULL THEN
    RAISE EXCEPTION 'points_floor_reconcile: no point category exists';
  END IF;

  INSERT INTO "points_log"
    ("id", "student_id", "category_id", "amount", "description",
     "awarded_by", "source_type", "term_id", "created_at")
  VALUES
    (gen_random_uuid()::text, p_student, v_category, v_adj,
     'تسوية الرصيد: الرصيد لا ينزل تحت الصفر',
     'SYSTEM', 'FLOOR_ADJUST', p_term, (now() AT TIME ZONE 'UTC'));
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION points_floor_trigger()
RETURNS TRIGGER AS $$
BEGIN
  -- The adjustment row itself never triggers a reconcile (no recursion).
  IF TG_OP = 'DELETE' THEN
    IF OLD."source_type" IS DISTINCT FROM 'FLOOR_ADJUST' THEN
      PERFORM points_floor_reconcile(OLD."student_id", OLD."term_id");
    END IF;
    RETURN NULL;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF OLD."source_type" IS DISTINCT FROM 'FLOOR_ADJUST'
       AND (OLD."student_id" IS DISTINCT FROM NEW."student_id"
            OR OLD."term_id" IS DISTINCT FROM NEW."term_id") THEN
      PERFORM points_floor_reconcile(OLD."student_id", OLD."term_id");
    END IF;
  END IF;

  IF NEW."source_type" IS DISTINCT FROM 'FLOOR_ADJUST' THEN
    PERFORM points_floor_reconcile(NEW."student_id", NEW."term_id");
  END IF;
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS "points_log_floor_at_zero" ON "points_log";
CREATE TRIGGER "points_log_floor_at_zero"
  AFTER INSERT OR DELETE
     OR UPDATE OF "amount", "student_id", "term_id", "source_type", "created_at"
  ON "points_log"
  FOR EACH ROW EXECUTE FUNCTION points_floor_trigger();

-- Backfill: every student with entries in the active course.
DO $$
DECLARE
  r RECORD;
BEGIN
  FOR r IN
    SELECT DISTINCT p."student_id", p."term_id"
      FROM "points_log" p
      JOIN "terms" t ON t."id" = p."term_id" AND t."is_active"
  LOOP
    PERFORM points_floor_reconcile(r."student_id", r."term_id");
  END LOOP;
END $$;

COMMIT;
