import {
  Controller,
  Get,
  Post,
  Delete,
  Body,
  Query,
  Param,
  UseGuards,
  Request,
  ParseUUIDPipe,
  BadRequestException,
} from '@nestjs/common';
import { AttendanceService } from './attendance.service';
import {
  MarkAttendanceDto,
  UnmarkAttendanceDto,
} from './dto/mark-attendance.dto';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { OwnStudentGuard } from '../auth/guards/own-student.guard';

/**
 * `?termId=` as the points endpoints read it:
 *   absent → undefined → the ACTIVE course
 *   0      → every course
 *   > 0    → that course
 */
function parseTermId(raw?: string): number | undefined {
  if (raw === undefined || raw === null || raw === '') return undefined;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 0) {
    throw new BadRequestException('قيمة غير صالحة للمعامل termId');
  }
  return n;
}

@Controller('api/v1/attendance')
@UseGuards(JwtAuthGuard, RolesGuard)
export class AttendanceController {
  constructor(private readonly attendanceService: AttendanceService) {}

  // POST /api/v1/attendance/mark — mark attendance for multiple students
  @Post('mark')
  @Roles('ADMIN', 'INSTRUCTOR')
  mark(@Body() dto: MarkAttendanceDto, @Request() req: any) {
    return this.attendanceService.markAttendance(dto, req.user.id);
  }

  // POST /api/v1/attendance/unmark - clear a saved attendance record.
  // Declared before any parameterised route so Nest never resolves
  // 'unmark' as an :id value.
  @Post('unmark')
  @Roles('ADMIN', 'INSTRUCTOR')
  unmark(@Body() dto: UnmarkAttendanceDto) {
    return this.attendanceService.unmarkAttendance(dto);
  }

  // GET /api/v1/attendance/sheet?date=2026-03-05&instructorId=xxx
  @Get('sheet')
  @Roles('ADMIN', 'INSTRUCTOR')
  getSheet(
    @Query('date') date: string,
    @Query('instructorId') instructorId?: string,
  ) {
    return this.attendanceService.getAttendanceSheet(date, instructorId);
  }

  // GET /api/v1/attendance/by-date?date=2026-03-05
  @Get('by-date')
  @Roles('ADMIN', 'INSTRUCTOR')
  getByDate(
    @Query('date') date: string,
    @Query('instructorId') instructorId?: string,
  ) {
    return this.attendanceService.getByDate(date, instructorId);
  }

  // GET /api/v1/attendance/student/:studentId?termId=
  // List and summary of ONE course — the active one unless termId is given.
  @Get('student/:studentId')
  @Roles('ADMIN', 'INSTRUCTOR', 'STUDENT')
  @UseGuards(OwnStudentGuard)
  getStudentHistory(
    @Param('studentId', ParseUUIDPipe) studentId: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('month') month?: string,
    @Query('termId') termId?: string,
  ) {
    return this.attendanceService.getStudentHistory(studentId, {
      page: page ? parseInt(page, 10) : 1,
      limit: limit ? parseInt(limit, 10) : 30,
      month,
      termId: parseTermId(termId),
    });
  }

  // GET /api/v1/attendance/stats?date=2026-03-05
  @Get('stats')
  @Roles('ADMIN', 'INSTRUCTOR')
  getDayStats(@Query('date') date: string) {
    return this.attendanceService.getDayStats(date);
  }

  // DELETE /api/v1/attendance/:id — delete attendance + cascade points
  @Delete(':id')
  @Roles('ADMIN')
  deleteAttendance(@Param('id', ParseUUIDPipe) id: string) {
    return this.attendanceService.deleteAttendance(id);
  }
}