import { randomUUID } from 'crypto';
import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

/**
 * «صور الفجر» — pictures an admin shows on the students' Fajr tab.
 *
 * Each picture shows until its expiry, then stays three more days for the
 * admin to extend it, and is deleted: nothing of children's photos
 * accumulates on the server.
 */
export const PHOTO_RULES = {
  /** A picture's size after the app compressed it. */
  maxBytes: 1_200_000,
  /** Pictures kept at once, shown or not. */
  maxStored: 60,
  /** Pictures a student's carousel receives. */
  maxShown: 30,
  captionMax: 120,
  minDays: 1,
  maxDays: 60,
  defaultDays: 14,
  /** Days an expired picture is kept before it is deleted. */
  purgeAfterDays: 3,
} as const;

export interface PhotoView {
  id: string;
  caption: string | null;
  /** When it was added (ISO); also its version for caches. */
  createdAt: string;
  version: number;
}

export interface PhotoAdminView extends PhotoView {
  enabled: boolean;
  expiresAt: string;
  bytes: number;
  /** Shown to students right now. */
  live: boolean;
}

interface Row {
  id: string;
  caption: string | null;
  enabled: boolean;
  bytes: number;
  expires_at: Date;
  created_at: Date;
}

/** JPEG, PNG or WEBP, judged by the bytes themselves. */
export function sniffImage(bytes: Buffer): string | null {
  if (
    bytes.length > 3 &&
    bytes[0] === 0xff &&
    bytes[1] === 0xd8 &&
    bytes[2] === 0xff
  )
    return 'image/jpeg';
  if (
    bytes.length > 8 &&
    bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
  )
    return 'image/png';
  if (
    bytes.length > 12 &&
    bytes.subarray(0, 4).toString('ascii') === 'RIFF' &&
    bytes.subarray(8, 12).toString('ascii') === 'WEBP'
  )
    return 'image/webp';
  return null;
}

/** Base64 (optionally a data: URL) → the picture's bytes, checked. */
export function decodePhoto(data: string): { bytes: Buffer; mime: string } {
  const b64 = data
    .replace(/^data:image\/[a-z]+;base64,/i, '')
    .replace(/\s+/g, '');
  if (!b64 || !/^[A-Za-z0-9+/]+={0,2}$/.test(b64)) {
    throw new BadRequestException('الصورة غير صالحة');
  }
  const bytes = Buffer.from(b64, 'base64');
  if (bytes.length > PHOTO_RULES.maxBytes) {
    throw new BadRequestException('حجم الصورة أكبر من المسموح (1.2 ميغابايت)');
  }
  const mime = sniffImage(bytes);
  if (!mime) {
    throw new BadRequestException('الصورة يجب أن تكون JPG أو PNG أو WEBP');
  }
  return { bytes, mime };
}

export function cleanCaption(v: unknown): string | null {
  if (v === null || v === undefined) return null;
  if (typeof v !== 'string') throw new BadRequestException('التعليق غير صالح');
  const s = v.replace(/\s+/g, ' ').trim();
  if (s.length > PHOTO_RULES.captionMax) {
    throw new BadRequestException(
      `التعليق أطول من ${PHOTO_RULES.captionMax} حرفاً`,
    );
  }
  return s || null;
}

export function cleanDays(v: unknown): number {
  if (v === null || v === undefined) return PHOTO_RULES.defaultDays;
  const n = typeof v === 'string' ? Number(v) : v;
  if (
    typeof n !== 'number' ||
    !Number.isInteger(n) ||
    n < PHOTO_RULES.minDays ||
    n > PHOTO_RULES.maxDays
  ) {
    throw new BadRequestException(
      `مدة العرض بين ${PHOTO_RULES.minDays} و${PHOTO_RULES.maxDays} يوماً`,
    );
  }
  return n;
}

const view = (r: Row): PhotoView => ({
  id: r.id,
  caption: r.caption,
  createdAt: r.created_at.toISOString(),
  version: r.created_at.getTime(),
});

@Injectable()
export class PhotosService {
  private readonly logger = new Logger(PhotosService.name);

  constructor(private readonly prisma: PrismaService) {}

  /** What a student's carousel shows: newest first. Never throws. */
  async shown(): Promise<PhotoView[]> {
    try {
      const rows = await this.prisma.$queryRaw<Row[]>`
        SELECT "id", "caption", "enabled", "bytes", "expires_at", "created_at"
        FROM "hub_photos"
        WHERE "enabled" AND "expires_at" > CURRENT_TIMESTAMP
        ORDER BY "created_at" DESC
        LIMIT ${PHOTO_RULES.maxShown}`;
      return rows.map(view);
    } catch (e) {
      // Table not there yet (migration pending): no photos.
      this.logger.warn(`hub_photos unavailable: ${String(e)}`);
      return [];
    }
  }

  /** The admin's list: everything kept, newest first. */
  async manage(): Promise<PhotoAdminView[]> {
    await this.purge();
    const rows = await this.prisma.$queryRaw<Row[]>`
      SELECT "id", "caption", "enabled", "bytes", "expires_at", "created_at"
      FROM "hub_photos"
      ORDER BY "created_at" DESC`;
    const now = Date.now();
    return rows.map((r) => ({
      ...view(r),
      enabled: r.enabled,
      expiresAt: r.expires_at.toISOString(),
      bytes: r.bytes,
      live: r.enabled && r.expires_at.getTime() > now,
    }));
  }

  async add(
    input: { data: string; caption?: string | null; days?: number },
    userId: string,
  ): Promise<PhotoAdminView[]> {
    const { bytes, mime } = decodePhoto(input.data);
    const caption = cleanCaption(input.caption);
    const days = cleanDays(input.days);
    await this.purge();
    const [{ n }] = await this.prisma.$queryRaw<{ n: number }[]>`
      SELECT COUNT(*)::int AS "n" FROM "hub_photos"`;
    if (n >= PHOTO_RULES.maxStored) {
      throw new BadRequestException(
        `وصلت إلى الحد الأقصى (${PHOTO_RULES.maxStored} صورة)، احذف بعض الصور القديمة أولاً`,
      );
    }
    await this.prisma.$executeRaw`
      INSERT INTO "hub_photos"
        ("id", "caption", "mime", "data", "bytes", "enabled", "expires_at", "created_by")
      VALUES (
        ${randomUUID()}::uuid, ${caption}, ${mime}, ${bytes}, ${bytes.length}, true,
        CURRENT_TIMESTAMP + make_interval(days => ${days}::int), ${userId}
      )`;
    return this.manage();
  }

  async update(
    id: string,
    input: { caption?: string | null; enabled?: boolean; days?: number },
  ): Promise<PhotoAdminView[]> {
    await this.exists(id);
    if (input.caption !== undefined) {
      const caption = cleanCaption(input.caption);
      await this.prisma.$executeRaw`
        UPDATE "hub_photos" SET "caption" = ${caption} WHERE "id" = ${id}::uuid`;
    }
    if (input.enabled !== undefined) {
      await this.prisma.$executeRaw`
        UPDATE "hub_photos" SET "enabled" = ${input.enabled === true}
        WHERE "id" = ${id}::uuid`;
    }
    if (input.days !== undefined) {
      const days = cleanDays(input.days);
      await this.prisma.$executeRaw`
        UPDATE "hub_photos"
        SET "expires_at" = CURRENT_TIMESTAMP + make_interval(days => ${days}::int)
        WHERE "id" = ${id}::uuid`;
    }
    return this.manage();
  }

  async remove(id: string): Promise<PhotoAdminView[]> {
    await this.prisma.$executeRaw`
      DELETE FROM "hub_photos" WHERE "id" = ${id}::uuid`;
    return this.manage();
  }

  /**
   * The picture itself, for anyone signed in to the mosque's app — while it
   * is shown, or always for an admin.
   */
  async image(
    id: string,
    admin: boolean,
  ): Promise<{ bytes: Buffer; mime: string }> {
    const rows = await this.prisma.$queryRaw<
      { mime: string; data: Buffer; live: boolean }[]
    >`
      SELECT "mime", "data",
             ("enabled" AND "expires_at" > CURRENT_TIMESTAMP) AS "live"
      FROM "hub_photos" WHERE "id" = ${id}::uuid`;
    const r = rows[0];
    if (!r || (!admin && !r.live)) {
      throw new NotFoundException('الصورة غير موجودة');
    }
    return { bytes: Buffer.from(r.data), mime: r.mime };
  }

  private async exists(id: string) {
    const rows = await this.prisma.$queryRaw<{ id: string }[]>`
      SELECT "id" FROM "hub_photos" WHERE "id" = ${id}::uuid`;
    if (!rows.length) throw new NotFoundException('الصورة غير موجودة');
  }

  /** Deletes pictures that expired more than three days ago. */
  private async purge() {
    try {
      await this.prisma.$executeRaw`
        DELETE FROM "hub_photos"
        WHERE "expires_at" < CURRENT_TIMESTAMP - make_interval(days => ${PHOTO_RULES.purgeAfterDays}::int)`;
    } catch (e) {
      this.logger.warn(`hub_photos purge failed: ${String(e)}`);
    }
  }
}
