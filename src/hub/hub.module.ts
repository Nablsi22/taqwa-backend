import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { HubController } from './hub.controller';
import { HubService } from './hub.service';
import { CalendarService } from './calendar.service';
import { HubSettingsService } from './hub-settings.service';
import { PresenceService } from './presence.service';
import { OccasionsService } from './occasions.service';

/** «بيت الطالب». NotificationService comes from the global NotificationModule. */
@Module({
  imports: [PrismaModule],
  controllers: [HubController],
  providers: [
    HubService,
    CalendarService,
    HubSettingsService,
    PresenceService,
    OccasionsService,
  ],
  exports: [CalendarService],
})
export class HubModule {}
