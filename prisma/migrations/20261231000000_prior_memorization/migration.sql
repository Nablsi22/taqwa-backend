-- ═══════════════════════════════════════════════════════════════════════════
-- Migration: prior_memorization
-- Date:      2026-12-31
--
-- Purpose
--   «محفوظات قديمة»: what a student had memorized before the mosque began
--   recording him — whole ajza' and whole surahs, one row per student.
--   Additive only — one new table; no recitation, point, attendance or
--   contest row is read or written by it.
--
--   It counts in how much of the Quran he holds (pages, percentage, green
--   surahs) and nowhere else: it earns no points.
--
-- Rollback
--   DROP TABLE IF EXISTS "prior_memorization";
-- ═══════════════════════════════════════════════════════════════════════════

CREATE TABLE IF NOT EXISTS "prior_memorization" (
  "student_id" TEXT         NOT NULL,
  "juz"        INTEGER[]    NOT NULL DEFAULT ARRAY[]::INTEGER[],
  "surahs"     INTEGER[]    NOT NULL DEFAULT ARRAY[]::INTEGER[],
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_by" TEXT,
  CONSTRAINT "prior_memorization_pkey" PRIMARY KEY ("student_id"),
  CONSTRAINT "prior_memorization_student_id_fkey"
    FOREIGN KEY ("student_id") REFERENCES "students"("id")
    ON DELETE CASCADE ON UPDATE CASCADE
);
