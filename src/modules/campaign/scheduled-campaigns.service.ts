import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { PrismaService } from 'src/prisma/prisma.service';
import { MessageService } from '../messaging/messaging.service';
import { CampaignStatus } from '@prisma/client';
import { EventEmitter2 } from '@nestjs/event-emitter';

@Injectable()
export class ScheduledCampaignsService implements OnModuleInit {
  private readonly logger = new Logger(ScheduledCampaignsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly messageService: MessageService,
    private readonly eventEmitter: EventEmitter2,
  ) {}

  async onModuleInit() {
    await this.checkAndSendOverdueCampaigns();
  }

  @Cron(CronExpression.EVERY_MINUTE)
  async checkScheduledCampaigns() {
    try {
      this.logger.log('Checking for scheduled campaigns to send');
      
      // Find campaigns that are scheduled and whose scheduled time has passed
      const scheduledCampaigns = await this.prisma.campaign.findMany({
        where: {
          status: CampaignStatus.SCHEDULED,
          scheduledAt: {
            lte: new Date(), // scheduled time is less than or equal to now
          },
          // Ensure the campaign has recipients
          recipients: {
            some: {}
          }
        },
        include: {
          recipients: true
        }
      });

      if (scheduledCampaigns.length > 0) {
        this.logger.log(`Found ${scheduledCampaigns.length} scheduled campaigns to send`);
        
        for (const campaign of scheduledCampaigns) {
          try {
            this.logger.log(`Sending scheduled campaign: ${campaign.id} - ${campaign.name}`);
            
            // Update campaign status to indicate it's being processed
            await this.prisma.campaign.update({
              where: { id: campaign.id },
              data: { status: CampaignStatus.SENDING }
            });
            
            // Emit campaign start event for real-time updates
            this.eventEmitter.emit(`campaign.${campaign.id}.start`, {
              campaignId: campaign.id,
              status: CampaignStatus.SENDING,
              totalRecipients: campaign.recipients.length,
              elapsedSeconds: 0,
              progress: {
                processed: 0,
                total: campaign.recipients.length,
                succeeded: 0,
                failed: 0
              }
            });
            
            // Send the campaign
            await this.messageService.sendBulkMessages(campaign.id, campaign.createdById);
            
            this.logger.log(`Successfully triggered sending of scheduled campaign: ${campaign.id}`);
          } catch (error) {
            this.logger.error(`Failed to send scheduled campaign ${campaign.id}: ${error.message}`);
            
            // Update campaign status to FAILED if sending failed
            await this.prisma.campaign.update({
              where: { id: campaign.id },
              data: { status: CampaignStatus.FAILED }
            });
            
            // Emit campaign error event for real-time updates
            this.eventEmitter.emit(`campaign.${campaign.id}.error`, {
              campaignId: campaign.id,
              status: CampaignStatus.FAILED,
              error: error.message,
              elapsedSeconds: 0
            });
          }
        }
      } else {
        this.logger.log('No scheduled campaigns to send at this time');
      }
    } catch (error) {
      this.logger.error('Error checking scheduled campaigns:', error);
    }
  }

  private async checkAndSendOverdueCampaigns() {
    try {
      this.logger.log('Checking for overdue scheduled campaigns');
      
      // Find campaigns that are scheduled but past their scheduled time
      const overdueCampaigns = await this.prisma.campaign.findMany({
        where: {
          status: CampaignStatus.SCHEDULED,
          scheduledAt: {
            lt: new Date(), // scheduled time is less than now (in the past)
          },
          // Ensure the campaign has recipients
          recipients: {
            some: {}
          }
        },
        include: {
          recipients: true
        }
      });

      if (overdueCampaigns.length > 0) {
        this.logger.log(`Found ${overdueCampaigns.length} overdue campaigns to send`);
        
        for (const campaign of overdueCampaigns) {
          try {
            this.logger.log(`Sending overdue campaign: ${campaign.id} - ${campaign.name}`);
            
            // Update campaign status to indicate it's being processed
            await this.prisma.campaign.update({
              where: { id: campaign.id },
              data: { status: CampaignStatus.SENDING }
            });
            
            // Emit campaign start event for real-time updates
            this.eventEmitter.emit(`campaign.${campaign.id}.start`, {
              campaignId: campaign.id,
              status: CampaignStatus.SENDING,
              totalRecipients: campaign.recipients.length,
              elapsedSeconds: 0,
              progress: {
                processed: 0,
                total: campaign.recipients.length,
                succeeded: 0,
                failed: 0
              }
            });
            
            // Send the campaign
            await this.messageService.sendBulkMessages(campaign.id, campaign.createdById);
            
            this.logger.log(`Successfully triggered sending of overdue campaign: ${campaign.id}`);
          } catch (error) {
            this.logger.error(`Failed to send overdue campaign ${campaign.id}: ${error.message}`);
            
            // Update campaign status to FAILED if sending failed
            await this.prisma.campaign.update({
              where: { id: campaign.id },
              data: { status: CampaignStatus.FAILED }
            });
            
            // Emit campaign error event for real-time updates
            this.eventEmitter.emit(`campaign.${campaign.id}.error`, {
              campaignId: campaign.id,
              status: CampaignStatus.FAILED,
              error: error.message,
              elapsedSeconds: 0
            });
          }
        }
      } else {
        this.logger.log('No overdue campaigns found');
      }
    } catch (error) {
      this.logger.error('Error checking overdue campaigns:', error);
    }
  }
}