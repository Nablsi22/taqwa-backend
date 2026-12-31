import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { isUUID } from 'class-validator';
import { PrismaService } from '../prisma/prisma.service';

/** Names the student whose page is being looked at. */
export const PREVIEW_HEADER = 'x-preview-student';

export interface PreviewRequest {
  method: string;
  path: string;
  headers: Record<string, string | string[] | undefined>;
  user?: { id: string; role: string };
  /** Set by the guard: the staff account looking. */
  previewedBy?: string;
}

/** What stays between students: no preview opens it. */
const PRIVATE = [/\/hub\/salam\/?$/];

/**
 * «معاينة صفحة الطالب» — an instructor sees a student's page as the student
 * sees it, without his password and without signing in as him.
 *
 * Most of that page already takes the student's id in the URL, where staff
 * may read it. The hub's routes and the announcements answer «me» instead;
 * with this header they answer for the named student. Three rules keep it a
 * look and nothing more:
 *   • staff only (ADMIN, INSTRUCTOR — the roles that may read any student);
 *   • GET only: whatever would write in the student's name is refused here,
 *     before it reaches a service;
 *   • greetings between students are not opened.
 *
 * Apply it between JwtAuthGuard and RolesGuard. No token is issued: the
 * header means nothing without the staff member's own.
 */
@Injectable()
export class StudentPreviewGuard implements CanActivate {
  constructor(private readonly prisma: PrismaService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<PreviewRequest>();
    const studentId = req.headers[PREVIEW_HEADER];
    if (studentId === undefined) return true;

    const user = req.user;
    if (!user || (user.role !== 'ADMIN' && user.role !== 'INSTRUCTOR'))
      throw new ForbiddenException('المعاينة لحسابات الأساتذة والإدارة');
    if (req.method !== 'GET')
      throw new ForbiddenException('هذه معاينة للمشاهدة فقط');
    if (PRIVATE.some((p) => p.test(req.path)))
      throw new ForbiddenException('رسائل الطلاب لا تظهر في المعاينة');
    if (typeof studentId !== 'string' || !isUUID(studentId))
      throw new NotFoundException('الطالب غير موجود');

    const student = await this.prisma.student.findUnique({
      where: { id: studentId },
      select: { userId: true, deletedAt: true },
    });
    if (!student || student.deletedAt)
      throw new NotFoundException('الطالب غير موجود');

    req.previewedBy = user.id;
    req.user = { id: student.userId, role: 'STUDENT' };
    return true;
  }
}
