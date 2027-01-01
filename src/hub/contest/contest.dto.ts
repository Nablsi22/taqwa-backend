import {
  IsBoolean,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  Min,
  ValidateIf,
} from 'class-validator';
import { CONTEST_RULES } from './contest.rules';
import { STAGE_REF } from './stage.logic';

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

/** POST /hub/contest/stages/start */
export class StartStageDto {
  /** A stage he has passed, to revise; absent: his next one. */
  @IsOptional()
  @IsString()
  @Matches(STAGE_REF, { message: 'المرحلة غير معروفة' })
  ref?: string;
}

/** POST /hub/contest/stages/answer */
export class AnswerStageDto {
  @IsUUID('all', { message: 'المرحلة غير معروفة' })
  attempt: string;

  /** The question's place in the stage, from 0. */
  @IsInt()
  @Min(0)
  @Max(CONTEST_RULES.questionsPerLevel - 1)
  index: number;

  /** The option he chose, from 0. */
  @IsInt()
  @Min(0)
  @Max(3)
  pick: number;
}

/** PUT /hub/contest/students/:id/juz */
export class StageJuzDto {
  /** Null: whatever his recitations say. */
  @ValidateIf((_, v) => v !== null)
  @IsInt({ message: 'رقم الجزء غير صالح' })
  @Min(1, { message: 'رقم الجزء غير صالح' })
  @Max(30, { message: 'رقم الجزء غير صالح' })
  juz: number | null;
}
