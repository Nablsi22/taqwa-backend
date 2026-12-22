import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { HubController } from './hub.controller';
import { HubService } from './hub.service';
import { CalendarService } from './calendar.service';
import { HubSettingsService } from './hub-settings.service';
import { PresenceService } from './presence.service';
import { OccasionsService } from './occasions.service';
import { PhotosController } from './photos.controller';
import { PhotosService } from './photos.service';

/** «بيت الطالب». NotificationService comes from the global NotificationModule. */
@Module({
  imports: [PrismaModule],
  controllers: [HubController, PhotosController],
  providers: [
    HubService,
    CalendarService,
    HubSettingsService,
    PresenceService,
    OccasionsService,
    PhotosService,
  ],
  exports: [CalendarService],
})
export class HubModule {}
