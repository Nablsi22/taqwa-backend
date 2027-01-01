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
import { ContestController } from './contest/contest.controller';
import { ContestService } from './contest/contest.service';
import { StagesController } from './contest/stages.controller';
import { StagesService } from './contest/stages.service';

/** «بيت الطالب». NotificationService comes from the global NotificationModule. */
@Module({
  imports: [PrismaModule],
  controllers: [
    HubController,
    PhotosController,
    ContestController,
    StagesController,
  ],
  providers: [
    HubService,
    CalendarService,
    HubSettingsService,
    PresenceService,
    OccasionsService,
    PhotosService,
    ContestService,
    StagesService,
  ],
  exports: [CalendarService],
})
export class HubModule {}
