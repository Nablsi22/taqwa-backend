import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { HUB_RULES, SALAM_MESSAGES } from './hub.rules';

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

/** GET /hub/calendar?from=YYYY-MM-DD&days=N */
export class CalendarQueryDto {
  /** Absent → today in Damascus. */
  @IsOptional()
  @IsString()
  @Matches(ISO_DAY, { message: 'التاريخ يجب أن يكون بصيغة YYYY-MM-DD' })
  from?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'عدد الأيام يجب أن يكون عدداً صحيحاً' })
  @Min(1)
  @Max(62)
  days?: number;
}

/** PUT /hub/hijri-date — «اليوم هو 21 رجب 1448». */
export class HijriDateDto {
  /** The civil day it is said of. */
  @IsString()
  @Matches(ISO_DAY, { message: 'التاريخ يجب أن يكون بصيغة YYYY-MM-DD' })
  date: string;

  @IsInt()
  @Min(1440)
  @Max(1460)
  year: number;

  @IsInt()
  @Min(1)
  @Max(12)
  month: number;

  @IsInt()
  @Min(1)
  @Max(30)
  day: number;
}

/** POST /hub/salam — one of the fixed greetings, never free text. */
export class SalamDto {
  @IsUUID('all', { message: 'الطالب غير صالح' })
  toStudentId: string;

  @IsIn(Object.keys(SALAM_MESSAGES), { message: 'رسالة غير معروفة' })
  code: string;
}

/** POST /hub/challenge — today's challenge done (or not after all). */
export class ChallengeDto {
  @IsBoolean()
  done: boolean;
}

/** POST /hub/dhikr — tasbihs counted since the phone's last report. */
export class DhikrDto {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(HUB_RULES.dhikrMaxPerReport)
  count: number;
}

/** POST /hub/quiz — the day's first attempt counts. */
export class QuizResultDto {
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(50)
  score: number;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(50)
  total: number;

  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(3_600_000)
  durationMs: number;
}

/** PUT /hub/settings — checked field by field in HubSettingsService. */
export class HubSettingsDto {
  @IsObject()
  settings: Record<string, unknown>;
}

/** PUT /hub/occasions — checked item by item in occasions.ts. */
export class OccasionsDto {
  @IsArray()
  @ArrayMaxSize(30)
  occasions: unknown[];
}

/** PUT /hub/occasions/:id/image — base64 JPG, PNG or WEBP. */
export class OccasionImageDto {
  @IsString()
  @MaxLength(1_000_000)
  data: string;
}

/** POST /hub/photos — checked again in PhotosService. */
export class AddPhotoDto {
  @IsString()
  @MaxLength(1_700_000)
  data: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  caption?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(60)
  days?: number;
}

/** PATCH /hub/photos/:id — an empty caption removes it. */
export class UpdatePhotoDto {
  @IsOptional()
  @IsString()
  @MaxLength(120)
  caption?: string;

  @IsOptional()
  @IsBoolean()
  enabled?: boolean;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(60)
  days?: number;
}
