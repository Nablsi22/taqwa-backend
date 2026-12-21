import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { CalendarService } from './calendar.service';
import { HubSettingsService } from './hub-settings.service';
import { monthStarts, toHijri } from './calendar/hijri';
import {
  ActiveOccasion,
  Occasion,
  activeOccasion,
  readStoredOccasions,
  sanitizeOccasions,
} from './occasions';

const LIST_KEY = 'occasions';
const imageKey = (id: string) => `occasion_image:${id}`;

/** A picture's decoded size, at most. */
export const MAX_IMAGE_BYTES = 700 * 1024;

export interface StoredImage {
  mime: string;
  data: string;
  version: number;
}

function sniffMime(bytes: Buffer): string | null {
  if (bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8)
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

/**
 * «المناسبات»: stored as one JSON list (app_settings 'occasions'), each
 * picture as its own row so the list stays small for every student's page.
 */
@Injectable()
export class OccasionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly calendar: CalendarService,
    private readonly settings: HubSettingsService,
  ) {}

  private cache: { at: number; value: Occasion[] } | null = null;

  private async read(key: string): Promise<unknown> {
    try {
      const rows = await this.prisma.$queryRaw<{ value: unknown }[]>`
        SELECT "value" FROM "app_settings" WHERE "key" = ${key}`;
      return rows[0]?.value ?? null;
    } catch {
      return null;
    }
  }

  private async write(key: string, value: unknown, userId: string) {
    await this.prisma.$executeRaw`
      INSERT INTO "app_settings" ("key", "value", "updated_at", "updated_by")
      VALUES (${key}, ${JSON.stringify(value)}::jsonb, CURRENT_TIMESTAMP, ${userId})
      ON CONFLICT ("key") DO UPDATE
        SET "value" = EXCLUDED."value",
            "updated_at" = CURRENT_TIMESTAMP,
            "updated_by" = EXCLUDED."updated_by"`;
  }

  private async remove(key: string) {
    await this.prisma.$executeRaw`
      DELETE FROM "app_settings" WHERE "key" = ${key}`;
  }

  /** Cached for a minute: every student's page reads it. */
  async list(): Promise<Occasion[]> {
    if (this.cache && Date.now() - this.cache.at < 60_000)
      return this.cache.value;
    const value = readStoredOccasions(await this.read(LIST_KEY));
    this.cache = { at: Date.now(), value };
    return value;
  }

  private async hijriToday() {
    const s = await this.settings.get();
    const today = this.calendar.today();
    return { today, hijri: toHijri(today, monthStarts(s.hijriOverrides)) };
  }

  /** What the student's page shows today, if anything. Never throws. */
  async active(): Promise<ActiveOccasion | null> {
    try {
      const [list, { today, hijri }] = await Promise.all([
        this.list(),
        this.hijriToday(),
      ]);
      return activeOccasion(list, today, hijri);
    } catch {
      return null;
    }
  }

  /** For the admin screen: the list, and which one is on today. */
  async overview() {
    const [occasions, { today, hijri }] = await Promise.all([
      this.list(),
      this.hijriToday(),
    ]);
    return {
      occasions,
      today,
      hijri,
      activeId: activeOccasion(occasions, today, hijri)?.id ?? null,
    };
  }

  async save(input: unknown, userId: string) {
    const before = await this.list();
    const next = sanitizeOccasions(input, before);
    await this.write(LIST_KEY, next, userId);
    this.cache = { at: Date.now(), value: next };
    const kept = new Set(next.map((o) => o.id));
    for (const o of before) {
      if (o.imageVersion && !kept.has(o.id)) {
        await this.remove(imageKey(o.id)).catch(() => undefined);
      }
    }
    return this.overview();
  }

  async setImage(id: string, data: string, userId: string) {
    const list = await this.list();
    const o = list.find((x) => x.id === id);
    if (!o) throw new NotFoundException('المناسبة غير موجودة، احفظها أولاً');
    const b64 = data.replace(/^data:image\/[a-z]+;base64,/i, '').trim();
    if (!/^[A-Za-z0-9+/]+={0,2}$/.test(b64)) {
      throw new BadRequestException('الصورة غير صالحة');
    }
    const bytes = Buffer.from(b64, 'base64');
    if (bytes.length > MAX_IMAGE_BYTES) {
      throw new BadRequestException(
        'حجم الصورة أكبر من المسموح (700 كيلوبايت)',
      );
    }
    const mime = sniffMime(bytes);
    if (!mime) {
      throw new BadRequestException('الصورة يجب أن تكون JPG أو PNG أو WEBP');
    }
    const version = Date.now();
    await this.write(
      imageKey(id),
      { mime, data: b64, version } satisfies StoredImage,
      userId,
    );
    const next = list.map((x) =>
      x.id === id ? { ...x, imageVersion: version } : x,
    );
    await this.write(LIST_KEY, next, userId);
    this.cache = { at: Date.now(), value: next };
    return this.overview();
  }

  async clearImage(id: string, userId: string) {
    const list = await this.list();
    await this.remove(imageKey(id));
    const next = list.map((x) =>
      x.id === id ? { ...x, imageVersion: null } : x,
    );
    await this.write(LIST_KEY, next, userId);
    this.cache = { at: Date.now(), value: next };
    return this.overview();
  }

  async image(id: string): Promise<StoredImage> {
    const v = (await this.read(imageKey(id))) as StoredImage | null;
    if (!v || typeof v.data !== 'string') {
      throw new NotFoundException('لا توجد صورة لهذه المناسبة');
    }
    return { mime: v.mime, data: v.data, version: v.version };
  }
}
