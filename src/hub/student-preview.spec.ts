/* eslint-disable @typescript-eslint/no-unsafe-argument --
   Hand-rolled Prisma double is untyped by design. */
import {
  ExecutionContext,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { AnnouncementController } from '../announcement/announcement.controller';
import { ContestController } from './contest/contest.controller';
import { HubController } from './hub.controller';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import {
  PREVIEW_HEADER,
  PreviewRequest,
  StudentPreviewGuard,
} from './student-preview.guard';

// ═══════════════════════════════════════════════════════════════════════════
// «معاينة صفحة الطالب» — what is being protected: staff may look at a
// student's page, and nothing can be done in his name while they look.
// ═══════════════════════════════════════════════════════════════════════════

const STUDENT = '7f1c2b1e-0c53-4b6a-9f6d-2f1f0a3b9c11';

function build(
  over: Partial<PreviewRequest>,
  student: { userId: string; deletedAt: Date | null } | null = {
    userId: 'u-student',
    deletedAt: null,
  },
) {
  const req: PreviewRequest = {
    method: 'GET',
    path: '/api/v1/hub/home',
    headers: { [PREVIEW_HEADER]: STUDENT },
    user: { id: 'u-staff', role: 'INSTRUCTOR' },
    ...over,
  };
  const prisma: any = {
    student: { findUnique: jest.fn().mockResolvedValue(student) },
  };
  const ctx = {
    switchToHttp: () => ({ getRequest: () => req }),
  } as unknown as ExecutionContext;
  return {
    req,
    prisma,
    run: () => new StudentPreviewGuard(prisma).canActivate(ctx),
  };
}

describe('StudentPreviewGuard', () => {
  it('changes nothing for a request without the header', async () => {
    const { req, prisma, run } = build({
      headers: {},
      method: 'POST',
      user: { id: 'u1', role: 'STUDENT' },
    });
    await expect(run()).resolves.toBe(true);
    expect(req.user).toEqual({ id: 'u1', role: 'STUDENT' });
    expect(req.previewedBy).toBeUndefined();
    expect(prisma.student.findUnique).not.toHaveBeenCalled();
  });

  it('answers an instructor or an admin as the student', async () => {
    for (const role of ['INSTRUCTOR', 'ADMIN']) {
      const { req, run } = build({ user: { id: 'u-staff', role } });
      await expect(run()).resolves.toBe(true);
      expect(req.user).toEqual({ id: 'u-student', role: 'STUDENT' });
      expect(req.previewedBy).toBe('u-staff');
    }
  });

  it('is closed to students, the course director and strangers', async () => {
    for (const user of [
      { id: 'u2', role: 'STUDENT' },
      { id: 'u3', role: 'SUPERVISOR' },
      undefined,
    ])
      await expect(build({ user }).run()).rejects.toBeInstanceOf(
        ForbiddenException,
      );
  });

  it('refuses every write', async () => {
    for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
      const { req, run } = build({ method });
      await expect(run()).rejects.toBeInstanceOf(ForbiddenException);
      expect(req.user!.id).toBe('u-staff');
    }
  });

  it('does not open the greetings between students', async () => {
    await expect(
      build({ path: '/api/v1/hub/salam' }).run(),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('refuses a malformed, unknown or removed student', async () => {
    await expect(
      build({ headers: { [PREVIEW_HEADER]: 'x' } }).run(),
    ).rejects.toBeInstanceOf(NotFoundException);
    await expect(build({}, null).run()).rejects.toBeInstanceOf(
      NotFoundException,
    );
    await expect(
      build({}, { userId: 'u', deletedAt: new Date() }).run(),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('stands after sign-in and before the role check on every controller it guards', () => {
    for (const c of [HubController, ContestController])
      expect(Reflect.getMetadata(GUARDS_METADATA, c)).toEqual([
        JwtAuthGuard,
        StudentPreviewGuard,
        RolesGuard,
      ]);
    // «الإعلانات»: what his own instructor and the admin told him.
    expect(
      Reflect.getMetadata(GUARDS_METADATA, AnnouncementController),
    ).toEqual([JwtAuthGuard, StudentPreviewGuard]);
  });
});
