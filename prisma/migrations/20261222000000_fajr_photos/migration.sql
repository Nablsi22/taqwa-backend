-- ═══════════════════════════════════════════════════════════════════════════
-- Migration: fajr_photos
-- Date:      2026-12-22
--
-- Purpose
--   «صور الفجر»: pictures an admin shows on the students' Fajr tab for a few
--   days. Additive only — one new table, nothing existing is touched.
--
--   Each picture is stored once, already compressed by the app (≤ 1.2 MB),
--   and leaves on its own: it stops showing at expires_at, and the server
--   deletes it three days later, so no archive of children's photos builds
--   up on the server.
--
-- Rollback
--   DROP TABLE IF EXISTS "hub_photos";
-- ═══════════════════════════════════════════════════════════════════════════

CREATE TABLE IF NOT EXISTS "hub_photos" (
  "id"         UUID         NOT NULL,
  "caption"    VARCHAR(120),
  "mime"       VARCHAR(20)  NOT NULL,
  "data"       BYTEA        NOT NULL,
  "bytes"      INTEGER      NOT NULL,
  "enabled"    BOOLEAN      NOT NULL DEFAULT true,
  "expires_at" TIMESTAMP(3) NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "created_by" TEXT,
  CONSTRAINT "hub_photos_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "hub_photos_expires_at_idx" ON "hub_photos" ("expires_at");
