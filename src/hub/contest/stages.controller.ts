import {
  Body,
  Controller,
  Get,
  GoneException,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Request,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../../auth/guards/roles.guard';
import { Roles } from '../../auth/decorators/roles.decorator';
import { StudentPreviewGuard } from '../student-preview.guard';
import type { ContestViewer } from './contest.service';
import { AnswerStageDto, StageJuzDto, StartStageDto } from './contest.dto';
import { StagesService } from './stages.service';

type Req = { user: { id: string; role: string } };

const viewerOf = (req: Req): ContestViewer => ({
  userId: req.user.id,
  role: req.user.role,
});

/**
 * «المراحل». The rate limits are per address, and the mosque's students share
 * one: what bounds a student is the lives and the one attempt he may have.
 */
@Controller('api/v1/hub/contest')
@UseGuards(JwtAuthGuard, StudentPreviewGuard, RolesGuard)
export class StagesController {
  constructor(private readonly stagesService: StagesService) {}

  // GET /api/v1/hub/contest/road — his stages, his lives, his friends.
  @Get('road')
  @Roles('STUDENT')
  road(@Request() req: Req) {
    return this.stagesService.road(viewerOf(req));
  }

  // POST /api/v1/hub/contest/stages/start  { ref? }
  @Post('stages/start')
  @HttpCode(200)
  @Roles('STUDENT')
  start(@Body() dto: StartStageDto, @Request() req: Req) {
    return this.stagesService.start(viewerOf(req), dto.ref);
  }

  // POST /api/v1/hub/contest/stages/answer  { attempt, index, pick }
  @Post('stages/answer')
  @HttpCode(200)
  @Roles('STUDENT')
  @Throttle({ default: { limit: 1200, ttl: 60_000 } })
  answer(@Body() dto: AnswerStageDto, @Request() req: Req) {
    return this.stagesService.answer(viewerOf(req), dto);
  }

  // GET /api/v1/hub/contest/stages — for apps before 1.6.0.
  @Get('stages')
  @Roles('STUDENT')
  legacy(@Request() req: Req) {
    return this.stagesService.legacyStages(viewerOf(req));
  }

  // POST /api/v1/hub/contest/stages — those apps sent a score of their own
  // reckoning; it is not believed any more.
  @Post('stages')
  @Roles('STUDENT')
  closed(): never {
    throw new GoneException('حدّث التطبيق إلى آخر إصدار لتُحفظ مراحلك');
  }

  // GET /api/v1/hub/contest/students/:id/juz — where his stages come from.
  @Get('students/:id/juz')
  @Roles('ADMIN', 'INSTRUCTOR')
  juz(@Param('id', ParseUUIDPipe) id: string) {
    return this.stagesService.juzOf(id);
  }

  // PUT /api/v1/hub/contest/students/:id/juz  { juz: 1 … 30 | null }
  @Put('students/:id/juz')
  @Roles('ADMIN', 'INSTRUCTOR')
  setJuz(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: StageJuzDto,
    @Request() req: Req,
  ) {
    return this.stagesService.setJuz(viewerOf(req), id, dto.juz);
  }
}
