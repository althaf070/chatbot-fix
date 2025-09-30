import { Module } from '@nestjs/common';
import { CampaignService } from './campaign.service';
import { CampaignController } from './campaign.controller';
import { ScheduledCampaignsService } from './scheduled-campaigns.service';
import { MessageService } from '../messaging/messaging.service';
import { PrismaModule } from 'src/prisma/prisma.module';
import { MessagingModule } from '../messaging/messaging.module';
import { EventEmitterModule } from '@nestjs/event-emitter';

@Module({
  imports: [PrismaModule, MessagingModule, EventEmitterModule],
  controllers: [CampaignController],
  providers: [CampaignService, ScheduledCampaignsService],
  exports: [CampaignService, ScheduledCampaignsService]
})
export class CampaignModule {}