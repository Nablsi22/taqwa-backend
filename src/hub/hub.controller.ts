import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
  Request,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { StudentPreviewGuard } from './student-preview.guard';
import { CalendarService } from './calendar.service';
import { HubService, Viewer } from './hub.service';
import { OccasionsService } from './occasions.service';
import {
  CalendarQueryDto,
  ChallengeDto,
  DhikrDto,
  HijriDateDto,
  HubSettingsDto,
  OccasionImageDto,
  OccasionsDto,
  QuizResultDto,
  SalamDto,
} from './hub.dto';

type Req = { user: { id: string; role: string }; previewedBy?: string };

const viewerOf = (req: Req): Viewer => ({
  userId: req.user.id,
  role: req.user.role,
  preview: req.previewedBy !== undefined,
});

/**
 * «بيت الطالب» — the mosque's day and the students' corner.
 * Nothing here earns or deducts points.
 */
@Controller('api/v1/hub')
@UseGuards(JwtAuthGuard, StudentPreviewGuard, RolesGuard)
export class HubController {
  constructor(
    private readonly hub: HubService,
    private readonly calendar: CalendarService,
    private readonly occasions: OccasionsService,
  ) {}

  // GET /api/v1/hub/calendar?from=YYYY-MM-DD&days=45
  // Hijri date, Damascus prayer times and occasions, day by day.
  @Get('calendar')
  @Roles('ADMIN', 'INSTRUCTOR', 'STUDENT')
  calendarRange(@Query() q: CalendarQueryDto) {
    return this.calendar.range(q.from, q.days ?? 45);
  }

  // GET /api/v1/hub/home — the student's page in one request.
  @Get('home')
  @Roles('ADMIN', 'INSTRUCTOR', 'STUDENT')
  home(@Request() req: Req) {
    return this.hub.home(viewerOf(req));
  }

  // POST /api/v1/hub/heartbeat — «أنا في التطبيق» (about once a minute).
  @Post('heartbeat')
  @Roles('STUDENT')
  heartbeat(@Request() req: Req) {
    return this.hub.heartbeat(viewerOf(req));
  }

  // POST /api/v1/hub/leave — left the app.
  @Post('leave')
  @Roles('STUDENT')
  leave(@Request() req: Req) {
    return this.hub.leave(viewerOf(req));
  }

  // GET /api/v1/hub/people — who is in the app now, and the حلقة.
  @Get('people')
  @Roles('ADMIN', 'INSTRUCTOR', 'STUDENT')
  people(@Request() req: Req) {
    return this.hub.people(viewerOf(req));
  }

  // POST /api/v1/hub/salam  { toStudentId, code }
  @Post('salam')
  @Roles('STUDENT')
  sendSalam(@Body() dto: SalamDto, @Request() req: Req) {
    return this.hub.sendSalam(viewerOf(req), dto);
  }

  // GET /api/v1/hub/salam — greetings received in the last 30 days.
  @Get('salam')
  @Roles('STUDENT')
  inbox(@Request() req: Req) {
    return this.hub.inbox(viewerOf(req));
  }

  // POST /api/v1/hub/salam/read
  @Post('salam/read')
  @Roles('STUDENT')
  markRead(@Request() req: Req) {
    return this.hub.markRead(viewerOf(req));
  }

  // GET /api/v1/hub/challenge — today's challenge.
  @Get('challenge')
  @Roles('ADMIN', 'INSTRUCTOR', 'STUDENT')
  challenge(@Request() req: Req) {
    return this.hub.challenge(viewerOf(req));
  }

  // POST /api/v1/hub/challenge  { done }
  @Post('challenge')
  @Roles('STUDENT')
  setChallenge(@Body() dto: ChallengeDto, @Request() req: Req) {
    return this.hub.setChallenge(viewerOf(req), dto.done);
  }

  // GET /api/v1/hub/dhikr — the mosque's tasbih today.
  @Get('dhikr')
  @Roles('ADMIN', 'INSTRUCTOR', 'STUDENT')
  dhikr(@Request() req: Req) {
    return this.hub.dhikr(viewerOf(req));
  }

  // POST /api/v1/hub/dhikr  { count }
  @Post('dhikr')
  @Roles('STUDENT')
  addDhikr(@Body() dto: DhikrDto, @Request() req: Req) {
    return this.hub.addDhikr(viewerOf(req), dto.count);
  }

  // GET /api/v1/hub/quiz — today's board.
  @Get('quiz')
  @Roles('ADMIN', 'INSTRUCTOR', 'STUDENT')
  quiz(@Request() req: Req) {
    return this.hub.quiz(viewerOf(req));
  }

  // POST /api/v1/hub/quiz  { score, total, durationMs }
  @Post('quiz')
  @Roles('STUDENT')
  saveQuiz(@Body() dto: QuizResultDto, @Request() req: Req) {
    return this.hub.saveQuiz(viewerOf(req), dto);
  }

  // GET /api/v1/hub/fajr-today — today's «فرسان الفجر».
  @Get('fajr-today')
  @Roles('ADMIN', 'INSTRUCTOR', 'STUDENT')
  fajrToday(@Request() req: Req) {
    return this.hub.fajrToday(viewerOf(req));
  }

  // GET /api/v1/hub/hijri-date — admin: today's Hijri date and what it could be.
  @Get('hijri-date')
  @Roles('ADMIN')
  hijriDate() {
    return this.calendar.hijriToday();
  }

  // PUT /api/v1/hub/hijri-date  { date, year, month, day }
  @Put('hijri-date')
  @Roles('ADMIN')
  setHijriDate(@Request() req: Req, @Body() dto: HijriDateDto) {
    return this.calendar.setHijriDay(dto.date, dto, req.user.id);
  }

  // GET /api/v1/hub/settings — admin: calendar corrections and more.
  @Get('settings')
  @Roles('ADMIN')
  getSettings() {
    return this.hub.getSettings();
  }

  // PUT /api/v1/hub/settings  { settings: {...} }
  @Put('settings')
  @Roles('ADMIN')
  saveSettings(@Body() dto: HubSettingsDto, @Request() req: Req) {
    return this.hub.saveSettings(viewerOf(req), dto.settings);
  }

  // ── «المناسبات» — greeting and decorations on the student's page ──

  // GET /api/v1/hub/occasions — admin: the list and which one is on today.
  @Get('occasions')
  @Roles('ADMIN')
  listOccasions() {
    return this.occasions.overview();
  }

  // PUT /api/v1/hub/occasions  { occasions: [...] }
  @Put('occasions')
  @Roles('ADMIN')
  saveOccasions(@Body() dto: OccasionsDto, @Request() req: Req) {
    return this.occasions.save(dto.occasions, req.user.id);
  }

  // GET /api/v1/hub/occasions/:id/image — { mime, data (base64), version }
  @Get('occasions/:id/image')
  @Roles('ADMIN', 'INSTRUCTOR', 'STUDENT')
  occasionImage(@Param('id', ParseUUIDPipe) id: string) {
    return this.occasions.image(id);
  }

  // PUT /api/v1/hub/occasions/:id/image  { data }
  @Put('occasions/:id/image')
  @Roles('ADMIN')
  setOccasionImage(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: OccasionImageDto,
    @Request() req: Req,
  ) {
    return this.occasions.setImage(id, dto.data, req.user.id);
  }

  // DELETE /api/v1/hub/occasions/:id/image
  @Delete('occasions/:id/image')
  @Roles('ADMIN')
  clearOccasionImage(
    @Param('id', ParseUUIDPipe) id: string,
    @Request() req: Req,
  ) {
    return this.occasions.clearImage(id, req.user.id);
  }
}
