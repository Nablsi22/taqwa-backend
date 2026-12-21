-- ═══════════════════════════════════════════════════════════════════════════
-- Migration: student_hub
-- Date:      2026-12-21
--
-- Purpose
--   Two new tables for the student's home page (additive — no existing table,
--   column, row or trigger is touched, so the frozen student APK and every
--   other client keep working exactly as before):
--
--   app_settings   one JSON value per key. Key 'hub' holds what an admin can
--                  correct without a new app: Hijri month starts (Syria's
--                  sighting), a whole-minute adjustment per prayer, official
--                  timetable days, the mosque's daily dhikr goal and the
--                  latest student app build.
--
--   hub_activity   one row per (user, day, kind, ref):
--                    CHALLENGE  ref = challenge code, value 1 = done
--                    DHIKR      ref = 'tasbih',       value = count that day
--                    QUIZ       ref = 'daily',        value = score, meta = {total, durationMs}
--                  Nothing here earns or deducts points.
--
-- Rollback
--   DROP TABLE IF EXISTS "hub_activity";
--   DROP TABLE IF EXISTS "app_settings";
-- ═══════════════════════════════════════════════════════════════════════════

CREATE TABLE IF NOT EXISTS "app_settings" (
  "key"        TEXT         NOT NULL,
  "value"      JSONB        NOT NULL,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_by" TEXT,
  CONSTRAINT "app_settings_pkey" PRIMARY KEY ("key")
);

CREATE TABLE IF NOT EXISTS "hub_activity" (
  "id"         TEXT         NOT NULL,
  "user_id"    TEXT         NOT NULL,
  "day"        DATE         NOT NULL,
  "kind"       TEXT         NOT NULL,
  "ref"        TEXT         NOT NULL DEFAULT '',
  "value"      INTEGER      NOT NULL DEFAULT 0,
  "meta"       JSONB,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "hub_activity_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "hub_activity_user_day_kind_ref_key"
  ON "hub_activity" ("user_id", "day", "kind", "ref");

CREATE INDEX IF NOT EXISTS "hub_activity_day_kind_idx"
  ON "hub_activity" ("day", "kind");
