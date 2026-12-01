import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { TermsModule } from '../terms/terms.module';
import { FajrController } from './fajr.controller';
import { FajrService } from './fajr.service';

@Module({
  imports: [PrismaModule, TermsModule],
  controllers: [FajrController],
  providers: [FajrService],
  exports: [FajrService],
})
export class FajrModule {}
