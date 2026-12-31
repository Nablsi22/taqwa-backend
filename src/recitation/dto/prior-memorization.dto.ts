import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsInt,
  Max,
  Min,
} from 'class-validator';

/**
 * «محفوظات قديمة» — the whole selection, not a change to it: what is sent
 * replaces what was saved, and two empty lists clear it.
 */
export class PriorMemorizationDto {
  /** Whole ajza', 1–30. */
  @IsArray()
  @ArrayMaxSize(30)
  @ArrayUnique({ message: 'جزء مكرر' })
  @IsInt({ each: true })
  @Min(1, { each: true, message: 'رقم الجزء غير صحيح' })
  @Max(30, { each: true, message: 'رقم الجزء غير صحيح' })
  juz: number[];

  /** Whole surahs, 1–114. */
  @IsArray()
  @ArrayMaxSize(114)
  @ArrayUnique({ message: 'سورة مكررة' })
  @IsInt({ each: true })
  @Min(1, { each: true, message: 'رقم السورة غير صحيح' })
  @Max(114, { each: true, message: 'رقم السورة غير صحيح' })
  surahs: number[];
}
