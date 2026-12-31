import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  Min,
} from 'class-validator';
import { CONTEST_RULES } from './contest.rules';

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

/** PUT /hub/contest/settings */
export class ContestSettingsDto {
  @IsBoolean()
  enabled: boolean;

  @IsOptional()
  @IsString()
  @Matches(ISO_DAY, { message: 'تاريخ البداية غير صالح' })
  start?: string | null;

  @IsOptional()
  @IsString()
  @Matches(ISO_DAY, { message: 'تاريخ النهاية غير صالح' })
  end?: string | null;
}

/** POST /hub/contest/stages — a finished level. */
export class StageResultDto {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(30)
  juz: number;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(CONTEST_RULES.levelsPerJuz)
  level: number;

  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(CONTEST_RULES.questionsPerLevel)
  score: number;
}
