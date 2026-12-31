import { Module } from '@nestjs/common';
import { RecitationController } from './recitation.controller';
import { RecitationService } from './recitation.service';
import { PriorMemorizationService } from './prior-memorization.service';
import { PrismaModule } from '../prisma/prisma.module';
import { PointRulesModule } from '../point-rules/point-rules.module';
import { PointsModule } from '../points/points.module';
import { TermsModule } from '../terms/terms.module';

@Module({
  imports: [PrismaModule, PointRulesModule, PointsModule, TermsModule],
  controllers: [RecitationController],
  providers: [RecitationService, PriorMemorizationService],
  exports: [RecitationService],
})
export class RecitationModule {}
