import { IsOptional, IsString, IsUUID, Matches } from 'class-validator';

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

/** The day being looked at. Absent → today in Damascus. */
export class FajrDayQueryDto {
  @IsOptional()
  @IsString()
  @Matches(ISO_DAY, { message: 'التاريخ يجب أن يكون بصيغة YYYY-MM-DD' })
  date?: string;
}

/** Record / undo one student's Fajr on one day. */
export class FajrMarkDto {
  @IsUUID('all', { message: 'studentId غير صالح' })
  studentId: string;

  /** YYYY-MM-DD. Absent → today in Damascus. */
  @IsOptional()
  @IsString()
  @Matches(ISO_DAY, { message: 'التاريخ يجب أن يكون بصيغة YYYY-MM-DD' })
  date?: string;
}
