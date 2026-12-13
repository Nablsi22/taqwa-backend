/**
 * ═══════════════════════════════════════════════════════════════════════════
 * scripts/preview-points-floor.ts — READ ONLY
 *
 * Shows, before migration 20261213000000_points_floor_at_zero is deployed,
 * exactly which students' balances in the ACTIVE course it will change.
 *
 * It applies the migration's rule to the live ledger in memory:
 *   walk the student's active-course entries by (created_at, id),
 *   balance := GREATEST(0, balance + amount)   — REDEMPTION resets to 0
 * and prints current balance → new balance for every student whose balance
 * changes. Nothing is written: one REPEATABLE READ, READ ONLY transaction.
 * A CSV copy goes to exports/points-floor-preview-<timestamp>.csv.
 *
 * Usage (PowerShell, from the backend folder):
 *   [Console]::OutputEncoding = [Text.Encoding]::UTF8
 *   $env:FLOOR_DATABASE_URL = '<Railway → Postgres → DATABASE_PUBLIC_URL>'
 *   npx ts-node --transpile-only scripts/preview-points-floor.ts
 *   Remove-Item Env:FLOOR_DATABASE_URL
 * ═══════════════════════════════════════════════════════════════════════════
 */
import * as fs from 'fs';
import * as path from 'path';

interface Row {
  student_id: string;
  amount: string;
  source_type: string | null;
}

interface Student {
  id: string;
  full_name: string;
  father_name: string;
  instructor: string | null;
  deleted: boolean;
}

async function main(): Promise<void> {
  const url = process.env.FLOOR_DATABASE_URL;
  if (!url) throw new Error('FLOOR_DATABASE_URL is not set.');
  if (!/^postgres(ql)?:\/\//.test(url)) {
    throw new Error('FLOOR_DATABASE_URL is not a postgres connection string.');
  }

  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { PrismaClient } =
    require('@prisma/client') as typeof import('@prisma/client');
  const prisma = new PrismaClient({ datasources: { db: { url } } });

  try {
    const result = await prisma.$transaction(
      async (tx) => {
        await tx.$executeRawUnsafe(
          'SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY',
        );
        const terms = await tx.$queryRawUnsafe<
          { id: number; name_ar: string }[]
        >('SELECT id, name_ar FROM terms WHERE is_active');
        if (terms.length !== 1) {
          throw new Error(
            `Expected exactly one active course, found ${terms.length}.`,
          );
        }
        const term = terms[0];
        const already = await tx.$queryRawUnsafe<{ n: number }[]>(
          `SELECT count(*)::int AS n FROM points_log WHERE source_type = 'FLOOR_ADJUST'`,
        );
        // Same order the migration walks in, decided by PostgreSQL itself.
        const rows = await tx.$queryRawUnsafe<Row[]>(
          `SELECT student_id, amount::text AS amount, source_type
           FROM points_log
          WHERE term_id = $1
          ORDER BY student_id, created_at, id`,
          term.id,
        );
        const students = await tx.$queryRawUnsafe<Student[]>(
          `SELECT s.id, s.full_name, s.father_name, i.full_name AS instructor,
                (s.deleted_at IS NOT NULL) AS deleted
           FROM students s
           LEFT JOIN instructors i ON i.id = s.instructor_id`,
        );
        return { term, rows, students, already: already[0].n };
        // Railway is far from Damascus: the default 5 s interactive-transaction
        // timeout is too short for four round trips over a slow link.
      },
      { maxWait: 30_000, timeout: 180_000 },
    );

    const info = new Map(result.students.map((s) => [s.id, s]));
    const walk = new Map<
      string,
      { raw: number; bal: number; adj: number; redemption: boolean }
    >();
    for (const r of result.rows) {
      const w = walk.get(r.student_id) ?? {
        raw: 0,
        bal: 0,
        adj: 0,
        redemption: false,
      };
      // Work in thousandths: points_log.amount is DECIMAL(7,3).
      const a = Math.round(Number(r.amount) * 1000);
      // An adjustment already written counts toward today's balance but is
      // not part of the walk — after the migration, before === after.
      if (r.source_type === 'FLOOR_ADJUST') {
        w.adj += a;
        walk.set(r.student_id, w);
        continue;
      }
      w.raw += a;
      if (r.source_type === 'REDEMPTION') {
        w.bal = 0;
        w.redemption = true;
      } else {
        w.bal = Math.max(0, w.bal + a);
      }
      walk.set(r.student_id, w);
    }

    const changes = [...walk.entries()]
      .map(([id, w]) => ({
        id,
        name: info.get(id)?.full_name ?? id,
        father: info.get(id)?.father_name ?? '',
        instructor: info.get(id)?.instructor ?? '',
        deleted: info.get(id)?.deleted ?? false,
        before: (w.raw + w.adj) / 1000,
        after: Math.max(w.bal, w.raw) / 1000,
        redemption: w.redemption,
      }))
      .filter((c) => c.after !== c.before)
      .sort((a, b) => a.before - b.before);

    const fmt = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(3));
    console.log('');
    console.log(`Active course: ${result.term.name_ar} (id ${result.term.id})`);
    console.log(`Students with entries: ${walk.size}`);
    console.log(`Existing FLOOR_ADJUST rows: ${result.already}`);
    console.log(`Students whose balance changes: ${changes.length}`);
    console.log(
      `Points returned in total: ${fmt(changes.reduce((s, c) => s + (c.after - c.before), 0))}`,
    );
    console.log('');
    console.log('before  →  after   (+returned)  student — instructor');
    for (const c of changes) {
      console.log(
        `${fmt(c.before).padStart(7)} → ${fmt(c.after).padStart(6)}   (+${fmt(c.after - c.before)})`.padEnd(
          32,
        ) +
          `${c.name} ${c.father} — ${c.instructor}` +
          (c.deleted ? '  [محذوف]' : '') +
          (c.redemption ? '  [استلم هدية]' : ''),
      );
    }

    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const dir = path.join(__dirname, '..', 'exports');
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, `points-floor-preview-${stamp}.csv`);
    const csv = [
      'student_id,name,father,instructor,before,after,returned,deleted,redemption',
      ...changes.map((c) =>
        [
          c.id,
          c.name,
          c.father,
          c.instructor,
          c.before,
          c.after,
          c.after - c.before,
          c.deleted,
          c.redemption,
        ]
          .map((v) => `"${String(v).replace(/"/g, '""')}"`)
          .join(','),
      ),
    ].join('\n');
    fs.writeFileSync(file, '﻿' + csv, 'utf8');
    console.log('');
    console.log(`CSV: ${file}`);
    console.log('Nothing was written to the database.');
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((e: unknown) => {
  console.error('X', e instanceof Error ? e.message : e);
  process.exit(1);
});
