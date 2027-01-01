-- ═══════════════════════════════════════════════════════════════════════════
-- Migration: stage_lives
-- Date:      2027-01-01
--
-- Purpose
--   «المراحل» are run by the server from now on: it makes the questions,
--   marks the answers and counts the lives.
--
--   stage_players   one row per student who lost a life or whose juz an
--                   instructor set. hurt_at is the database's clock, so the
--                   date of a phone changes nothing.
--   stage_attempts  the stage he is playing, with its right answers. At most
--                   two rows per student (a stage, and one he revises): a new
--                   one takes the place of the last.
--
--   Passed stages stay where they were (hub_activity, kind STAGE); the index
--   serves the road, which counts them for every student.
--
--   The mosque's goal for a day becomes 10000 salawat, whatever was saved
--   before; an admin can still change it.
--
--   Additive only — no recitation, point, attendance or contest row changes.
--
-- Rollback
--   DROP TABLE IF EXISTS "stage_attempts";
--   DROP TABLE IF EXISTS "stage_players";
--   DROP INDEX IF EXISTS "hub_activity_stage_idx";
-- ═══════════════════════════════════════════════════════════════════════════

CREATE TABLE IF NOT EXISTS "stage_players" (
  "student_id" TEXT           NOT NULL,
  "lives"      SMALLINT       NOT NULL DEFAULT 5,
  "hurt_at"    TIMESTAMPTZ(3),
  "juz"        SMALLINT,
  "juz_by"     TEXT,
  CONSTRAINT "stage_players_pkey" PRIMARY KEY ("student_id"),
  CONSTRAINT "stage_players_lives_check" CHECK ("lives" BETWEEN 0 AND 5),
  CONSTRAINT "stage_players_juz_check" CHECK ("juz" BETWEEN 1 AND 30),
  CONSTRAINT "stage_players_student_id_fkey"
    FOREIGN KEY ("student_id") REFERENCES "students"("id")
    ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE IF NOT EXISTS "stage_attempts" (
  "id"         UUID           NOT NULL,
  "student_id" TEXT           NOT NULL,
  "practice"   BOOLEAN        NOT NULL,
  "ref"        VARCHAR(12)    NOT NULL,
  "state"      VARCHAR(8)     NOT NULL DEFAULT 'OPEN',
  "questions"  JSONB          NOT NULL,
  "picks"      SMALLINT[]     NOT NULL DEFAULT ARRAY[]::SMALLINT[],
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "stage_attempts_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "stage_attempts_student_id_fkey"
    FOREIGN KEY ("student_id") REFERENCES "students"("id")
    ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "stage_attempts_student_practice_key"
  ON "stage_attempts" ("student_id", "practice");

CREATE INDEX IF NOT EXISTS "hub_activity_stage_idx"
  ON "hub_activity" ("user_id", "ref") WHERE "kind" = 'STAGE';

UPDATE "app_settings"
SET "value" = jsonb_set("value", '{dhikrDailyGoal}', '10000'::jsonb)
WHERE "key" = 'hub' AND jsonb_typeof("value") = 'object';
