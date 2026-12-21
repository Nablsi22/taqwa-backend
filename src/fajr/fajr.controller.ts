import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Request,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { OwnStudentGuard } from '../auth/guards/own-student.guard';
import { FajrService } from './fajr.service';
import { FajrDayQueryDto, FajrMarkDto } from './fajr.dto';

/**
 * «فرسان الفجر» — any instructor may record Fajr attendance for any
 * student of any حلقة. Each attended Fajr adds FAJR_RULES.points to the
 * student's balance in the active course, at most once per day.
 */
@Controller('api/v1/fajr')
@UseGuards(JwtAuthGuard, RolesGuard)
export class FajrController {
  constructor(private readonly fajr: FajrService) {}

  // GET /api/v1/fajr/board?date=YYYY-MM-DD
  @Get('board')
  @Roles('ADMIN', 'INSTRUCTOR')
  board(
    @Query() q: FajrDayQueryDto,
    @Request() req: { user: { id: string; role: string } },
  ) {
    return this.fajr.board(
      { userId: req.user.id, role: req.user.role },
      q.date,
    );
  }

  // GET /api/v1/fajr/student/:studentId/history — the student's Fajr days.
  // A student's own account reads its own record only (OwnStudentGuard).
  @Get('student/:studentId/history')
  @Roles('ADMIN', 'INSTRUCTOR', 'SUPERVISOR', 'STUDENT')
  @UseGuards(OwnStudentGuard)
  history(
    @Param('studentId', new ParseUUIDPipe()) studentId: string,
    @Request() req: { user: { id: string; role: string } },
  ) {
    return this.fajr.history(
      { userId: req.user.id, role: req.user.role },
      studentId,
    );
  }

  // POST /api/v1/fajr/attend  { studentId, date? }
  @Post('attend')
  @Roles('ADMIN', 'INSTRUCTOR')
  attend(
    @Body() dto: FajrMarkDto,
    @Request() req: { user: { id: string; role: string } },
  ) {
    return this.fajr.attend({ userId: req.user.id, role: req.user.role }, dto);
  }

  // POST /api/v1/fajr/undo  { studentId, date? } — a recording mistake only.
  @Post('undo')
  @Roles('ADMIN', 'INSTRUCTOR')
  undo(
    @Body() dto: FajrMarkDto,
    @Request() req: { user: { id: string; role: string } },
  ) {
    return this.fajr.undo({ userId: req.user.id, role: req.user.role }, dto);
  }
}
