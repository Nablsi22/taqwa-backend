import {
  Controller,
  Get,
  Post,
  Delete,
  Put,
  Body,
  Param,
  Query,
  Req,
  UseGuards,
  ParseUUIDPipe,
  BadRequestException,
} from '@nestjs/common';
import { RecitationService } from './recitation.service';
import {
  CreateRecitationDto,
  CreateRecitationBatchDto,
  BulkMaqraaDto,
} from './dto/create-recitation.dto';
import { CreateHadithRecitationDto } from './dto/create-hadith-recitation.dto';
import { PriorMemorizationDto } from './dto/prior-memorization.dto';
import { PriorMemorizationService } from './prior-memorization.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { OwnStudentGuard } from '../auth/guards/own-student.guard';

/**
 * `termId` query parameter, shared by the course-scoped reads below.
 *
 *   absent → undefined → the ACTIVE course
 *   0      → every course (admin browsing full history)
 *   > 0    → that specific course
 *
 * `undefined` and `0` mean different things, so no truthiness check here.
 */
function parseTermId(raw?: string): number | undefined {
  if (raw === undefined || raw === null || raw === '') return undefined;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 0) {
    throw new BadRequestException('قيمة غير صالحة للمعامل termId');
  }
  return n;
}

@Controller('api/v1/recitations')
@UseGuards(JwtAuthGuard, RolesGuard)
export class RecitationController {
  constructor(
    private readonly recitationService: RecitationService,
    private readonly priorMemorization: PriorMemorizationService,
  ) {}

  // POST /recitations — single recitation (legacy, still supported)
  @Post()
  @Roles('INSTRUCTOR', 'ADMIN')
  async create(@Body() dto: CreateRecitationDto, @Req() req: any) {
    const instructorId = req.user.id;
    return this.recitationService.create(dto, instructorId);
  }

  // POST /recitations/batch — multi-segment session (NEW)
  // Declared as a static route, so it must be BEFORE any `:id` post routes.
  @Post('batch')
  @Roles('INSTRUCTOR', 'ADMIN')
  async createBatch(
    @Body() dto: CreateRecitationBatchDto,
    @Req() req: any,
  ) {
    const instructorId = req.user.id;
    return this.recitationService.createBatch(dto, instructorId);
  }

  // POST /recitations/maqraa — bulk MAQRAA
  @Post('maqraa')
  @Roles('INSTRUCTOR', 'ADMIN')
  async createBulkMaqraa(@Body() dto: BulkMaqraaDto, @Req() req: any) {
    const instructorId = req.user.id;
    return this.recitationService.createBulkMaqraa(dto, instructorId);
  }

  // POST /recitations/hadith — record one Nawawi-40 hadith recitation
  // Static route — declared before the `:id` matcher below.
  @Post('hadith')
  @Roles('INSTRUCTOR', 'ADMIN')
  async recordHadith(
    @Body() dto: CreateHadithRecitationDto,
    @Req() req: any,
  ) {
    const instructorId = req.user.id;
    return this.recitationService.recordHadithRecitation(dto, instructorId);
  }

  // GET /recitations/suras
  @Get('suras')
  @Roles('INSTRUCTOR', 'ADMIN', 'STUDENT')
  getSuraList() {
    return this.recitationService.getSuraList();
  }

  // GET /recitations/hadith/rules — all 42 Nawawi rules (rules-read roles)
  // Static route — declared before the `:id` matcher below.
  @Get('hadith/rules')
  @Roles('ADMIN', 'INSTRUCTOR', 'SUPERVISOR')
  getHadithRules() {
    return this.recitationService.getHadithRules();
  }

  // GET /recitations/overview
  @Get('overview')
  @Roles('INSTRUCTOR', 'ADMIN')
  async getOverview(@Req() req: any, @Query('termId') termId?: string) {
    const instructorId = req.user.id;
    return this.recitationService.getInstructorOverview(instructorId, {
      termId: parseTermId(termId),
    });
  }

  // Static student route — before any student/:id/... matchers below
  @Get('student/:id/next-suggestion')
  @Roles('INSTRUCTOR', 'ADMIN', 'STUDENT')
  @UseGuards(OwnStudentGuard)
  async getNextSuggestion(@Param('id') studentId: string) {
    return this.recitationService.getNextSuggestion(studentId);
  }

  // GET /recitations/student/:id/hadith-progress
  // Nawawi-40 memorization map — cumulative across terms (see service).
  @Get('student/:id/hadith-progress')
  @Roles('INSTRUCTOR', 'ADMIN', 'STUDENT', 'SUPERVISOR')
  @UseGuards(OwnStudentGuard)
  async getStudentHadithProgress(@Param('id') studentId: string) {
    return this.recitationService.getStudentHadithProgress(studentId);
  }

  @Get('student/:id/progress')
  @Roles('INSTRUCTOR', 'ADMIN', 'STUDENT', 'SUPERVISOR')
  @UseGuards(OwnStudentGuard)
  async getStudentProgress(@Param('id') studentId: string) {
    return this.recitationService.getStudentProgress(studentId);
  }

  // «محفوظات قديمة» — what he had memorized before the mosque recorded him.
  // Fills his pages and his green surahs; earns no points.
  // GET /recitations/student/:id/prior
  @Get('student/:id/prior')
  @Roles('INSTRUCTOR', 'ADMIN', 'SUPERVISOR')
  async getPrior(@Param('id') studentId: string) {
    return this.priorMemorization.view(studentId);
  }

  // PUT /recitations/student/:id/prior  { juz: [..], surahs: [..] }
  @Put('student/:id/prior')
  @Roles('INSTRUCTOR', 'ADMIN')
  async savePrior(
    @Param('id') studentId: string,
    @Body() dto: PriorMemorizationDto,
    @Req() req: any,
  ) {
    return this.priorMemorization.save(studentId, dto, req.user.id);
  }

  @Get('student/:id/history')
  @Roles('INSTRUCTOR', 'ADMIN', 'STUDENT', 'SUPERVISOR')
  @UseGuards(OwnStudentGuard)
  async getStudentRecitations(
    @Param('id') studentId: string,
    @Query('termId') termId?: string,
  ) {
    return this.recitationService.getStudentRecitations(studentId, {
      termId: parseTermId(termId),
    });
  }

  @Get('student/:id/homework')
  @Roles('INSTRUCTOR', 'ADMIN', 'STUDENT', 'SUPERVISOR')
  @UseGuards(OwnStudentGuard)
  async getStudentHomework(@Param('id') studentId: string) {
    return this.recitationService.getStudentHomework(studentId);
  }

  // DELETE /recitations/:id — admin only
  @Delete(':id')
  @Roles('ADMIN')
  async deleteRecitation(@Param('id', ParseUUIDPipe) id: string) {
    return this.recitationService.deleteRecitation(id);
  }
}