import {
  Controller,
  Get,
  Post,
  Put,
  Delete,
  Body,
  Param,
  Query,
  UseGuards,
  Request,
  ParseUUIDPipe,
  BadRequestException,
} from '@nestjs/common';
import { PointsService } from './points.service';
import { AwardPointsDto } from './dto/award-points.dto';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { OwnStudentGuard } from '../auth/guards/own-student.guard';
import { UpdateCategoryDto } from './dto/update-category.dto';

/**
 * Parse the `termId` query parameter shared by every read endpoint below.
 *
 *   absent  → undefined → the service falls back to the ACTIVE course
 *   0       → no course filter (admin viewing the full history)
 *   > 0     → that specific course
 *
 * `undefined` and `0` are different answers, so a truthiness check would be
 * wrong here.
 */
function parseTermId(raw?: string): number | undefined {
  if (raw === undefined || raw === null || raw === '') return undefined;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 0) {
    throw new BadRequestException('قيمة غير صالحة للمعامل termId');
  }
  return n;
}

/** More than the mosque will ever have: «everyone». */
const ALL_STUDENTS = 5000;

@Controller('api/v1/points')
@UseGuards(JwtAuthGuard, RolesGuard)
export class PointsController {
  constructor(private readonly pointsService: PointsService) {}

  /**
   * GET /api/v1/points/categories
   * Get all active point categories (legacy — kept for compat)
   */
  @Get('categories')
  @Roles('ADMIN', 'INSTRUCTOR')
  getCategories() {
    return this.pointsService.getCategories();
  }

  /**
   * POST /api/v1/points/award (LEGACY)
   * Old endpoint that takes a categoryId. Kept so existing app
   * builds keep working until everyone updates. New clients
   * should use POST /points/manual instead.
   */
  @Post('award')
  @Roles('ADMIN', 'INSTRUCTOR')
  award(@Body() dto: AwardPointsDto, @Request() req: any) {
    return this.pointsService.awardPoints(dto, req.user.id);
  }

  /**
   * POST /api/v1/points/manual (NEW)
   * Single entry point for instructor manual point awards.
   *
   * Two modes:
   *   1. Rule-based:  { studentId, ruleId }
   *      Amount and description come from the rule. Locked.
   *   2. Custom:      { studentId, amount, reason }
   *      Free amount, REQUIRED reason. Sign of amount = earn/deduct.
   *
   * Optional in both modes: `date` ('YYYY-MM-DD', «تاريخ التسجيل»).
   */
  @Post('manual')
  @Roles('ADMIN', 'INSTRUCTOR')
  awardManual(@Body() body: any, @Request() req: any) {
    return this.pointsService.awardManualPoints(
      {
        studentId: body?.studentId,
        ruleId: body?.ruleId,
        amount: body?.amount,
        reason: body?.reason,
        date: body?.date,
      },
      req.user.id,
    );
  }

  /**
   * GET /api/v1/points/student/:studentId/rank
   *
   * Returns { rank, total, totalPoints } for one student. Declared
   * ahead of the two-segment student route so resolution order is
   * never in question.
   */
  @Get('student/:studentId/rank')
  @Roles('ADMIN', 'INSTRUCTOR', 'STUDENT', 'SUPERVISOR')
  @UseGuards(OwnStudentGuard)
  getStudentRank(
    @Param('studentId', ParseUUIDPipe) studentId: string,
    @Query('termId') termId?: string,
  ) {
    return this.pointsService.getStudentRank(studentId, parseTermId(termId));
  }

  /**
   * GET /api/v1/points/student/:studentId
   * Get points history for a student
   */
  @Get('student/:studentId')
  @Roles('ADMIN', 'INSTRUCTOR', 'STUDENT', 'SUPERVISOR')
  @UseGuards(OwnStudentGuard)
  getStudentPoints(
    @Param('studentId', ParseUUIDPipe) studentId: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('termId') termId?: string,
  ) {
    return this.pointsService.getStudentPoints(studentId, {
      page: page ? parseInt(page, 10) : 1,
      limit: limit ? parseInt(limit, 10) : 30,
      termId: parseTermId(termId),
    });
  }

  /**
   * GET /api/v1/points/leaderboard
   */
  @Get('leaderboard')
  @Roles('ADMIN', 'INSTRUCTOR', 'STUDENT')
  getLeaderboard(
    @Query('limit') limit?: string,
    @Query('instructorId') instructorId?: string,
    @Query('termId') termId?: string,
  ) {
    const n = Number(limit ?? 20);
    const asked = Number.isInteger(n) && n > 0 ? Math.min(n, ALL_STUDENTS) : 20;
    return this.pointsService.getLeaderboard({
      // Apps before 1.6.0 ask for a hundred where they mean everyone.
      limit: asked === 100 ? ALL_STUDENTS : asked,
      instructorId,
      termId: parseTermId(termId),
    });
  }

  /**
   * DELETE /api/v1/points/log/:id
   */
  @Delete('log/:id')
  @Roles('ADMIN')
  deleteLog(@Param('id', ParseUUIDPipe) id: string) {
    return this.pointsService.deleteLog(id);
  }

  /**
   * PUT /api/v1/points/categories/:id
   */
  @Put('categories/:id')
  @Roles('ADMIN')
  updateCategory(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateCategoryDto,
  ) {
    return this.pointsService.updateCategory(id, dto);
  }
}
