import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Request,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../../auth/guards/roles.guard';
import { Roles } from '../../auth/decorators/roles.decorator';
import { StudentPreviewGuard } from '../student-preview.guard';
import { ContestService, ContestViewer } from './contest.service';
import { ContestSettingsDto, StageResultDto } from './contest.dto';

type Req = { user: { id: string; role: string } };

const viewerOf = (req: Req): ContestViewer => ({
  userId: req.user.id,
  role: req.user.role,
});

/** «المسابقة القرآنية الكبرى» — see contest.rules.ts for the rules. */
@Controller('api/v1/hub/contest')
@UseGuards(JwtAuthGuard, StudentPreviewGuard, RolesGuard)
export class ContestController {
  constructor(private readonly contest: ContestService) {}

  // GET /api/v1/hub/contest — phase, my place, everyone's, the latest.
  @Get()
  @Roles('ADMIN', 'INSTRUCTOR', 'STUDENT')
  overview(@Request() req: Req) {
    return this.contest.overview(viewerOf(req));
  }

  // GET /api/v1/hub/contest/fajr — Fajr on consecutive days, ranked.
  @Get('fajr')
  @Roles('ADMIN', 'INSTRUCTOR', 'STUDENT')
  fajr(@Request() req: Req) {
    return this.contest.fajrStreaks(viewerOf(req));
  }

  // GET /api/v1/hub/contest/stages — the ajza' he has reached.
  @Get('stages')
  @Roles('STUDENT')
  stages(@Request() req: Req) {
    return this.contest.stages(viewerOf(req));
  }

  // POST /api/v1/hub/contest/stages  { juz, level, score }
  @Post('stages')
  @Roles('STUDENT')
  saveStage(@Body() dto: StageResultDto, @Request() req: Req) {
    return this.contest.saveStage(viewerOf(req), dto);
  }

  // GET /api/v1/hub/contest/settings
  @Get('settings')
  @Roles('ADMIN')
  settings() {
    return this.contest.getSettings();
  }

  // PUT /api/v1/hub/contest/settings  { enabled, start, end }
  @Put('settings')
  @Roles('ADMIN')
  saveSettings(@Body() dto: ContestSettingsDto, @Request() req: Req) {
    return this.contest.saveSettings(viewerOf(req), dto);
  }

  // GET /api/v1/hub/contest/students/:id
  @Get('students/:id')
  @Roles('ADMIN', 'INSTRUCTOR', 'STUDENT')
  student(@Param('id', ParseUUIDPipe) id: string, @Request() req: Req) {
    return this.contest.student(viewerOf(req), id);
  }
}
