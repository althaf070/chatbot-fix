import { FileUploadService } from './../file-upload/file-upload.service';
import {
  Injectable,
  Logger,
  BadRequestException,
  Inject,
  forwardRef,
  InternalServerErrorException,
  NotFoundException,
  OnModuleInit
} from '@nestjs/common';
import { PrismaService } from 'src/prisma/prisma.service';
import { ConfigService } from '@nestjs/config';
import { HttpService } from '@nestjs/axios';
import { firstValueFrom } from 'rxjs';
import { WebhookService } from '../webhook/webhook.service';
import {
  CampaignStatus,
  MessageStatus,
  CampaignRecipientStatus,
  MessageType
} from '@prisma/client';
import { EventEmitter2 } from '@nestjs/event-emitter';
import {
  BackgroundJob,
  WhatsAppTemplate
} from 'src/common/types/whatsapp.types';
import PQueue from 'p-queue';

@Injectable()
export class MessageService implements OnModuleInit {
  private readonly logger = new Logger(MessageService.name);
  private readonly baseUrl: string;
  private readonly systemToken: string;
  private readonly wabaId: string;
  private readonly phoneId: string;
  private readonly rateLimitDelay: number;
  private readonly sytemUserId: string;
  private activeJobs: Map<string, BackgroundJob> = new Map();
  private processingQueue: string[] = [];
  private maxConcurrentJobs = 3;
  private isProcessing = false;
  private queueInterval: NodeJS.Timeout | null = null;
  private readonly campaignQueue: PQueue;
  private readonly recipientQueue: PQueue;

  constructor(
    private readonly prisma: PrismaService,
    private readonly configService: ConfigService,
    private readonly httpService: HttpService,
    @Inject(forwardRef(() => WebhookService))
    private readonly webhookService: WebhookService,
    private readonly eventEmitter: EventEmitter2,
    private readonly fileUploadService: FileUploadService
  ) {
    this.baseUrl = this.configService.getOrThrow<string>('meta.baseUrl');
    this.systemToken =
      this.configService.getOrThrow<string>('meta.systemToken');
    this.wabaId = this.configService.getOrThrow<string>('meta.wabaId');
    this.phoneId = this.configService.getOrThrow<string>('meta.phoneId');
    this.rateLimitDelay =
      this.configService.get<number>('meta.rateLimitDelay') ?? 1000;
    this.campaignQueue = new PQueue({
      concurrency:
        this.configService.get<number>('meta.maxConcurrentJobs') ?? 5,
      autoStart: true
    });
    this.sytemUserId = this.configService.getOrThrow<string>('app.aiAutoReply.systemUserId');

    this.recipientQueue = new PQueue({
      concurrency: 5, // Reduce concurrency
      intervalCap: 5, // Limit to 5 requests per interval
      interval: 2000 // 2 seconds
    });
  }

  async onModuleInit() {
    try {
      this.logger.log('Starting message queue processing');
      this.queueInterval = setInterval(() => this.processQueue(), 1000);
      this.cleanupStaleJobsInterval();
    } catch (error) {
      this.logger.error(`Failed to initialize queue: ${error.message}`);
    }
  }

  async sendBulkMessages(
    campaignId: string,
    userId: string
  ): Promise<{ success: boolean; jobId: string }> {
    try {
      const campaign = await this.validateCampaign(this.prisma, campaignId);

      this.activeJobs.set(campaignId, {
        campaignId,
        userId,
        status: 'pending',
        createdAt: Date.now(),
        progress: {
          total: campaign.recipients.length,
          processed: 0,
          succeeded: 0,
          failed: 0
        }
      });

      this.processingQueue.push(campaignId);
      this.logger.log(`Added campaign ${campaignId} to processing queue`);

      // Emit campaign queued event for real-time updates
      this.eventEmitter.emit(`campaign.${campaignId}.start`, {
        campaignId,
        status: CampaignStatus.READY_TO_SEND,
        totalRecipients: campaign.recipients.length,
        elapsedSeconds: 0,
        progress: {
          processed: 0,
          total: campaign.recipients.length,
          succeeded: 0,
          failed: 0
        }
      });

      // Immediately notify clients that the campaign is queued
      this.webhookService.notifyCampaignStatus(
        campaignId,
        CampaignStatus.READY_TO_SEND,
        {
          totalRecipients: campaign.recipients.length,
          progress: {
            processed: 0,
            total: campaign.recipients.length,
            succeeded: 0,
            failed: 0
          }
        },
        'queued'
      );

      return { success: true, jobId: campaignId };
    } catch (error) {
      this.logger.error(
        `Failed to initialize campaign ${campaignId}: ${error.message}`
      );
      return { success: false, jobId: campaignId };
    }
  }

  private async processQueue() {
    if (this.isProcessing || this.processingQueue.length === 0) return;

    this.isProcessing = true;
    try {
      while (
        this.getActiveJobCount() < this.maxConcurrentJobs &&
        this.processingQueue.length > 0
      ) {
        const campaignId = this.processingQueue.shift();
        if (campaignId && this.activeJobs.has(campaignId)) {
          const job = this.activeJobs.get(campaignId);
          if (job && job.status === 'pending') {
            job.status = 'processing';
            // Fire and forget, but track completion for concurrency
            this.processCampaign(job)
              .catch((err) => {
                this.logger.error(
                  `Error processing campaign ${campaignId}: ${err.message}`
                );
              })
              .finally(() => {
                this.activeJobs.delete(campaignId);
              });
          }
        }
      }
    } catch (error) {
      this.logger.error(`Error in processQueue: ${error.message}`);
      await this.delay(5000);
    } finally {
      this.isProcessing = false;
    }
  }

  private getActiveJobCount(): number {
    return Array.from(this.activeJobs.values()).filter(
      (job) => job.status === 'processing'
    ).length;
  }

  private async processCampaign(job: BackgroundJob) {
    const { campaignId, userId } = job;
    const startTime = Date.now();

    try {
      const campaign = await this.prisma.campaign.findUnique({
        where: { id: campaignId },
        include: {
          recipients: {
            include: { contact: true }
          }
        }
      });

      if (!campaign || !campaign.templateName) {
        throw new Error('Campaign not found or invalid template');
      }

      const template = await this.fetchTemplateByName(campaign.templateName);

      await this.prisma.campaign.update({
        where: { id: campaignId },
        data: { status: CampaignStatus.SENDING, startedAt: new Date() }
      });

      // Emit campaign start event for real-time updates
      this.eventEmitter.emit(`campaign.${campaignId}.start`, {
        campaignId,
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

      // Notify clients that sending has started
      this.webhookService.notifyCampaignStatus(
        campaignId,
        CampaignStatus.SENDING,
        {
          totalRecipients: campaign.recipients.length,
          elapsedSeconds: 0,
          progress: {
            processed: 0,
            total: campaign.recipients.length,
            succeeded: 0,
            failed: 0
          }
        },
        'start'
      );

      const results = await this.processRecipients(
        campaign,
        template,
        userId,
        job
      );

      // Calculate duration
      const durationMs = Date.now() - startTime;
      const durationSeconds = Math.floor(durationMs / 1000);
      const totalMinutes = Math.ceil(durationMs / 60000);
      const duration = this.formatDuration(durationMs);

      // Determine final status
      const finalStatus =
        results.errorCount === 0 && results.successCount > 0
          ? CampaignStatus.COMPLETED
          : results.successCount === 0 && results.errorCount > 0
            ? CampaignStatus.FAILED
            : CampaignStatus.PARTIALLY_COMPLETED;

      await this.prisma.campaign.update({
        where: { id: campaignId },
        data: {
          status: finalStatus,
          endedAt: new Date(),
          totalMinutes
        }
      });

      // Emit campaign completion event for real-time updates
      this.eventEmitter.emit(`campaign.${campaignId}.complete`, {
        campaignId,
        status: finalStatus,
        totalRecipients: job.progress?.total ?? campaign.recipients.length,
        elapsedSeconds: durationSeconds,
        totalMinutes,
        progress: {
          total: job.progress?.total ?? campaign.recipients.length,
          processed: job.progress?.processed ?? campaign.recipients.length,
          succeeded: results.successCount,
          failed: results.errorCount
        },
        stats: {
          total: job.progress?.total ?? campaign.recipients.length,
          succeeded: results.successCount,
          failed: results.errorCount,
          duration,
          elapsedSeconds: durationSeconds,
          totalMinutes
        }
      });

      // Send completion update to frontend
      this.webhookService.notifyCampaignStatus(
        campaignId,
        finalStatus,
        {
          stats: {
            total: job.progress?.total ?? campaign.recipients.length,
            succeeded: results.successCount,
            failed: results.errorCount,
            duration,
            elapsedSeconds: durationSeconds,
            totalMinutes
          }
        },
        'complete'
      );
    } catch (error) {
      this.logger.error(
        `Failed to process campaign ${campaignId}: ${error.message}`
      );
      const durationMs = Date.now() - startTime;
      const totalMinutes = Math.ceil(durationMs / 60000);

      // Update campaign status to FAILED
      await this.prisma.campaign
        .update({
          where: { id: campaignId },
          data: {
            status: CampaignStatus.FAILED,
            endedAt: new Date(),
            totalMinutes
          }
        })
        .catch((e) => this.logger.error('Failed to update campaign status', e));

      // Emit campaign error event for real-time updates
      this.eventEmitter.emit(`campaign.${campaignId}.error`, {
        campaignId,
        status: CampaignStatus.FAILED,
        error: error.message,
        elapsedSeconds: Math.floor(durationMs / 1000),
        totalMinutes
      });

      // Send error update to frontend
      this.webhookService.notifyCampaignStatus(
        campaignId,
        CampaignStatus.FAILED,
        {
          error: error.message,
          elapsedSeconds: Math.floor(durationMs / 1000),
          totalMinutes
        },
        'error'
      );
    } finally {
      await this.delay(this.rateLimitDelay);
    }
  }
  private async processRecipients(
    campaign: any,
    template: WhatsAppTemplate,
    userId: string,
    job: BackgroundJob
  ) {
    const results = {
      successCount: 0,
      errorCount: 0,
      errors: [] as Array<{
        recipientId: string;
        contactId?: string | null;
        error: string;
      }>,
      deliveryTimes: [] as number[],
      campaignStatus: 'COMPLETED' as string
    };
    const startTime = Date.now();

    if (!job?.progress) {
      this.logger.error(`No active job found for campaign ${campaign.id}`);
      throw new InternalServerErrorException(
        `No active job for campaign ${campaign.id}`
      );
    }

    job.progress.processed = 0;
    job.progress.succeeded = 0;
    job.progress.failed = 0;

  
    await Promise.all(
      campaign.recipients.map((recipient: any) =>
        this.recipientQueue.add(async () => {
          try {
            const result = await this.processRecipient(
              recipient,
              template,
              campaign.id,
              userId
            );

   
            if (job.progress) {
              job.progress.processed++;
            }
            if (result.success) {
              if (job.progress) job.progress.succeeded++;
              results.successCount++;
              if (result.deliveryTime) {
                results.deliveryTimes.push(Number(result.deliveryTime));
              }
              
              // Emit individual recipient success update for real-time progress with CURRENT values
              this.webhookService.notifyRecipientUpdate(
                campaign.id,
                recipient.id,
                recipient.contact?.id ?? recipient.id,
                'DELIVERED',
                job.progress?.processed || 0,
                job.progress?.total || 0,
                job.progress?.succeeded || 0, // This now includes the current success
                job.progress?.failed || 0
              );
              
              this.logger.log(
                `✅ Successfully processed recipient ${recipient.id} for campaign ${campaign.id} - Progress: ${job.progress?.succeeded}/${job.progress?.total}`
              );
            } else {
              if (job.progress) job.progress.failed++;
              results.errorCount++;
              results.errors.push({
                recipientId: recipient.id,
                contactId: recipient.contact?.id ?? null,
                error: 'Processing failed'
              });
              
              // Emit individual recipient failure update (for failure count only) with CURRENT values
              this.webhookService.notifyRecipientUpdate(
                campaign.id,
                recipient.id,
                recipient.contact?.id ?? recipient.id,
                'FAILED',
                job.progress?.processed || 0,
                job.progress?.total || 0,
                job.progress?.succeeded || 0,
                job.progress?.failed || 0 // This now includes the current failure
              );
              
              this.logger.warn(
                `❌ Failed to process recipient ${recipient.id} for campaign ${campaign.id} - Failures: ${job.progress?.failed}/${job.progress?.total}`
              );
            }
            // Emit debounced progress updates every few recipients to avoid overwhelming the frontend
            const shouldEmitProgress = job.progress && (
              job.progress.processed % 5 === 0 || // Every 5 processed recipients
              job.progress.processed === job.progress.total // Or on completion
            );
            
            if (shouldEmitProgress) {
              const elapsedMs = Date.now() - startTime;
              const elapsedSeconds = Math.floor(elapsedMs / 1000);
              const avgDeliveryTime = results.deliveryTimes.length
                ? (
                    results.deliveryTimes.reduce((sum, time) => sum + time, 0) /
                    results.deliveryTimes.length
                  ).toFixed(1)
                : '0';

              if (job.progress) {
                this.eventEmitter.emit(`campaign.${campaign.id}.progress`, {
                  campaignId: campaign.id,
                  status: CampaignStatus.SENDING,
                  totalRecipients: job.progress.total,
                  elapsedSeconds: elapsedSeconds,
                  progress: {
                    total: job.progress.total,
                    processed: job.progress.processed,
                    succeeded: job.progress.succeeded,
                    failed: job.progress.failed
                  },
                  avgDeliveryTime
                });

                this.webhookService.trackCampaignProgress(
                  campaign.id,
                  job.progress.total,
                  job.progress.processed,
                  job.progress.succeeded,
                  job.progress.failed,
                  CampaignStatus.SENDING,
                  elapsedSeconds,
                  avgDeliveryTime
                );
              }
            }
          } catch (err) {
            // Handle errors in processing a single recipient
            if (job.progress) {
              job.progress.processed++;
              job.progress.failed++;
            }
            results.errorCount++;
            results.errors.push({
              recipientId: recipient.id,
              contactId: recipient.contact?.id ?? null,
              error: err?.message || 'Processing failed'
            });
            
            // Emit individual recipient failure update with CURRENT values
            this.webhookService.notifyRecipientUpdate(
              campaign.id,
              recipient.id,
              recipient.contact?.id ?? recipient.id,
              'FAILED',
              job.progress?.processed || 0,
              job.progress?.total || 0,
              job.progress?.succeeded || 0,
              job.progress?.failed || 0 // This now includes the current failure
            );
            
            this.logger.error(
              `❌ Error processing recipient ${recipient.id} for campaign ${campaign.id}: ${err?.message || err} - Failures: ${job.progress?.failed}/${job.progress?.total}`
            );
          }
        })
      )
    );

    // Determine final campaign status
    if (results.errorCount > 0 && results.successCount === 0) {
      results.campaignStatus = 'FAILED';
      if (job.progress) {
        this.webhookService.notifyCampaignStatus(
          campaign.id,
          CampaignStatus.FAILED,
          {
            progress: {
              processed: job.progress.processed,
              total: job.progress.total,
              succeeded: job.progress.succeeded,
              failed: job.progress.failed
            }
          },
          'error'
        );
      } else {
        this.webhookService.notifyCampaignStatus(
          campaign.id,
          CampaignStatus.FAILED,
          {
            progress: {
              processed: 0,
              total: 0,
              succeeded: 0,
              failed: 0
            }
          },
          'error'
        );
      }
    } else if (results.errorCount > 0) {
      results.campaignStatus = 'PARTIALLY_COMPLETED';
    }

    this.logger.log(
      `Campaign ${campaign.id} processing completed with status: ${results.campaignStatus}`,
      {
        successCount: results.successCount,
        errorCount: results.errorCount,
        errors: results.errors
      }
    );

    const finalCampaignStatus =
      results.campaignStatus === 'COMPLETED'
        ? CampaignStatus.COMPLETED
        : results.campaignStatus === 'FAILED'
          ? CampaignStatus.FAILED
          : CampaignStatus.PARTIALLY_COMPLETED;

    // Guard job.progress for final event
    const progressObj = job.progress
      ? {
          processed: job.progress.processed,
          total: job.progress.total,
          succeeded: job.progress.succeeded,
          failed: job.progress.failed
        }
      : {
          processed: 0,
          total: 0,
          succeeded: 0,
          failed: 0
        };

    const avgDeliveryTime =
      results.deliveryTimes.length > 0
        ? (
            results.deliveryTimes.reduce((sum, time) => sum + time, 0) /
            results.deliveryTimes.length
          ).toFixed(1)
        : '0';

    this.eventEmitter.emit(`campaign.${campaign.id}.complete`, {
      campaignId: campaign.id,
      status: finalCampaignStatus,
      totalRecipients: progressObj.total,
      elapsedSeconds: Math.floor((Date.now() - startTime) / 1000),
      progress: progressObj,
      avgDeliveryTime
    });

    this.webhookService.notifyCampaignStatus(
      campaign.id,
      finalCampaignStatus,
      {
        progress: progressObj,
        avgDeliveryTime
      },
      'complete'
    );

    return results;
  }

  private async processRecipient(
    recipient: any,
    template: WhatsAppTemplate,
    campaignId: string,
    userId: string
  ) {
    const { contact } = recipient;

    if (!contact) {
      this.logger.warn(`Missing contact for recipient ${recipient.id}`);
      await this.markRecipientFailed(
        recipient.id,
        'Missing contact',
        (recipient.retryCount ?? 0) + 1
      );
      this.webhookService.notifyRecipientStatus(
        campaignId,
        recipient.id,
        recipient.contact?.id ?? recipient.id,
        'FAILED',
        undefined,
        'Missing contact'
      );
      return { success: false, error: 'Missing contact' };
    }

    try {
      const startTime = Date.now();
      const conversation = await this.getOrCreateConversation(contact.id);
      const components = await this.prepareTemplateComponents(
        template,
        contact,
        template.name
      );

      const savedMessage = await this.prisma.message.create({
        data: {
          conversationId: conversation.id,
          content: this.createMessageContent(template, contact),
          status: 'PENDING',
          direction: 'OUTBOUND',
          senderId: userId,
          campaignId,
          messageType: 'TEMPLATE'
        }
      });

      const response = await this.sendWhatsAppMessage(
        contact.phoneNumber,
        template.name,
        components,
        template.language?.code || 'en_US'
      );

      if (!response.data?.messages?.[0]?.id) {
        throw new InternalServerErrorException(
          'No message ID returned from WhatsApp API'
        );
      }

      const deliveryTimeMs = Date.now() - startTime;
      const deliveryTime = (deliveryTimeMs / 1000).toFixed(1);

      await this.markMessageSent(savedMessage.id, response.data.messages[0].id);
      await this.markRecipientSent(recipient.id);

      await this.updateConversationLastMessage(
        conversation.id,
        this.createMessageContent(template, contact),
        'TEMPLATE',
        savedMessage.id
      );

      this.webhookService.notifyRecipientStatus(
        campaignId,
        recipient.id,
        contact.id,
        'DELIVERED', // Change from 'SENT' to 'DELIVERED' for campaign progress tracking
        savedMessage.id,
        undefined,
        deliveryTime
      );

      return { success: true, deliveryTime };
    } catch (error) {
      const errorMessage = this.extractErrorMessage(error);
      this.logger.error(
        `Failed to send to ${contact.phoneNumber}: ${errorMessage}`
      );

      const savedMessage = await this.prisma.message.findFirst({
        where: {
          campaignId,
          conversationId: (await this.getOrCreateConversation(contact.id)).id
        }
      });

      if (savedMessage) {
        await this.markMessageFailed(savedMessage.id).catch((e) =>
          this.logger.error('Failed to update message status', e)
        );
        await this.updateConversationLastMessage(
          savedMessage.conversationId,
          this.createMessageContent(template, contact),
          'TEMPLATE',
          savedMessage.id
        );
      }

      await this.markRecipientFailed(
        recipient.id,
        errorMessage,
        (recipient.retryCount ?? 0) + 1
      );

      this.webhookService.notifyRecipientStatus(
        campaignId,
        recipient.id,
        contact.id,
        'FAILED',
        savedMessage?.id,
        errorMessage
      );

      throw error;
    }
  }

  private async getOrCreateConversation(contactId: string) {
    return this.prisma.conversation.upsert({
      where: { contactId },
      create: { contactId },
      update: {}
    });
  }

  private async prepareTemplateComponents(
    template: WhatsAppTemplate,
    contact: any,
    templateName: string
  ) {
    const components: any[] = [];

    const headerComponent = template.components?.find(
      (c) => c.type === 'HEADER'
    );
    if (headerComponent) {
      if (headerComponent.format === 'TEXT' && headerComponent.text) {
        const matches = headerComponent.text.match(/{{(\d+)}}/g) || [];
        if (matches.length > 0) {
          const headerParams = matches.map((match) => {
            const num = match.replace(/{{|}}/g, '');
            return {
              type: 'text',
              text: this.getPlaceholderValue(num, contact)
            };
          });
          components.push({ type: 'header', parameters: headerParams });
        } else {
          components.push({ type: 'header' });
        }
      } else if (
        ['IMAGE', 'VIDEO', 'DOCUMENT'].includes(headerComponent.format || '')
      ) {
        const templateMedia = await this.prisma.templateMedia.findFirst({
          where: { template_name: templateName }
        });

        if (!templateMedia?.file_url) {
          this.logger.error(
            `Media file_url missing for template ${templateName} with ${headerComponent.format} header`
          );
          throw new BadRequestException(
            `Media file_url missing for ${headerComponent.format ?? 'unknown'} header`
          );
        }

        const format = (headerComponent.format ?? '').toLowerCase();
        components.push({
          type: 'header',
          parameters: [
            {
              type: format,
              [format]: { link: templateMedia.file_url }
            }
          ]
        });
      }
    }

    const bodyComponent = template.components?.find((c) => c.type === 'BODY');
    if (bodyComponent?.text?.includes('{{')) {
      const bodyParams = (bodyComponent.text.match(/{{(\d+)}}/g) || []).map(
        (match) => {
          const num = match.replace(/{{|}}/g, '');
          return {
            type: 'text',
            text: this.getPlaceholderValue(num, contact)
          };
        }
      );
      components.push({ type: 'body', parameters: bodyParams });
    }

    this.logger.log(`Prepared components for template ${templateName}`, {
      components
    });
    this.logger.log('Component prepared', components);
    return components;
  }

  private getPlaceholderValue(num: string, contact: any): string {
    const placeholders: Record<string, string> = {
      '1': contact.name || 'User',
      '2': contact.email || 'N/A',
      '3': contact.phoneNumber || 'N/A'
    };
    return placeholders[num] || 'N/A';
  }

  private createMessageContent(template: WhatsAppTemplate, contact: any) {
    return JSON.stringify({
      template,
      placeholders: {
        1: this.getPlaceholderValue('1', contact),
        2: this.getPlaceholderValue('2', contact),
        3: this.getPlaceholderValue('3', contact)
      }
    });
  }

  private async sendWhatsAppMessage(
    phoneNumber: string,
    templateName: string,
    components: any[],
    languageCode: string
  ) {
    const payload = {
      messaging_product: 'whatsapp',
      to: phoneNumber,
      type: 'template',
      template: {
        name: templateName,
        language: { code: languageCode },
        components
      }
    };

    try {
      this.logger.log(`Sending WhatsApp message to ${phoneNumber}`, {
        payload
      });
      const response = await firstValueFrom(
        this.httpService.post(
          `${this.baseUrl}/${this.phoneId}/messages`,
          payload,
          {
            headers: {
              Authorization: `Bearer ${this.systemToken}`,
              'Content-Type': 'application/json'
            }
          }
        )
      );

      this.logger.log(`WhatsApp API response for ${phoneNumber}:`, {
        status: response.status,
        statusText: response.statusText,
        data: response.data
      });

      if (response.data.error) {
        throw new InternalServerErrorException(
          `WhatsApp API error: ${JSON.stringify(response.data.error)}`
        );
      }

      return response;
    } catch (error) {
      this.logger.error(
        `Failed to send WhatsApp message to ${phoneNumber}`,
        error
      );
      if (error.response?.status === 429) {
        throw new Error('Rate limit exceeded');
      }
      throw error;
    }
  }

  private async markMessageSent(messageId: string, externalId?: string) {
    return this.prisma.message.update({
      where: { id: messageId },
      data: {
        status: MessageStatus.SENT,
        sentAt: new Date(),
        ...(externalId && { externalId })
      }
    });
  }

  private async markMessageFailed(messageId: string) {
    return this.prisma.message.update({
      where: { id: messageId },
      data: {
        status: MessageStatus.FAILED
      }
    });
  }

  private async markRecipientSent(recipientId: string) {
    return this.prisma.campaignRecipient.update({
      where: { id: recipientId },
      data: {
        status: CampaignRecipientStatus.DELIVERED,
        deliveredAt: new Date()
      }
    });
  }

  private async markRecipientFailed(
    recipientId: string,
    error: string,
    retryCount: number
  ) {
    return this.prisma.campaignRecipient.update({
      where: { id: recipientId },
      data: {
        status: CampaignRecipientStatus.FAILED,
        skipReason: error,
        retryCount
      }
    });
  }

  private extractErrorMessage(error: any): string {
    if (error.response) {
      return `WhatsApp API Error: ${error.response.status} - ${JSON.stringify(error.response.data)}`;
    }
    return error.message || 'Unknown error';
  }

  private delay(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  private formatDuration(ms: number): string {
    const hours = Math.floor(ms / (1000 * 60 * 60));
    const minutes = Math.floor((ms % (1000 * 60 * 60)) / (1000 * 60));
    return `${hours}h ${minutes}m`;
  }

  private cleanupStaleJobsInterval() {
    setInterval(
      () => {
        const timeout = 60 * 60 * 1000;
        for (const [id, job] of this.activeJobs) {
          if (Date.now() - job.createdAt > timeout) {
            this.activeJobs.delete(id);
            this.logger.warn(`Cleaned up stale job: ${id}`);
          }
        }
      },
      10 * 60 * 1000
    );
  }

  getJobStatus(campaignId: string) {
    return this.activeJobs.get(campaignId) || { status: 'not_found' };
  }

  private async validateCampaign(prisma: PrismaService, campaignId: string) {
    const campaign = await prisma.campaign.findUnique({
      where: { id: campaignId },
      include: {
        recipients: {
          include: { contact: true }
        }
      }
    });

    if (!campaign) {
      throw new BadRequestException('Campaign not found');
    }

    if (!campaign.templateName) {
      throw new BadRequestException('Campaign does not have a template name');
    }

    if (!campaign.recipients.length) {
      throw new BadRequestException('Campaign has no recipients');
    }

    return campaign;
  }

  private async updateConversationLastMessage(
    conversationId: string,
    message: string,
    messageType: MessageType,
    lastMessageId?: string
  ) {
    try {
      let lastMessage: string;
  
      switch (messageType) {
        case MessageType.TEMPLATE:
          lastMessage = 'Template Message';
          break;
        case MessageType.AUDIO:
          lastMessage = 'Audio Message';
          break;
        case MessageType.IMAGE:
          lastMessage = 'Image Message';
          break;
        case MessageType.VIDEO:
          lastMessage = 'Video Message';
          break;
        case MessageType.DOCUMENT:
          lastMessage = 'Document Message';
          break;
        case MessageType.TEXT:
          lastMessage = message;
          break;
        default:
          lastMessage = message || `${messageType} Message`;
          break;
      }
  
      // Guard: only update if the new message is newer than the current lastMessageId
      if (lastMessageId) {
        const existing = await this.prisma.conversation.findUnique({
          where: { id: conversationId },
          select: { lastMessageId: true }
        });
        if (existing?.lastMessageId) {
          const [currentMsg, newMsg] = await Promise.all([
            this.prisma.message.findUnique({
              where: { id: existing.lastMessageId },
              select: { sentAt: true, createdAt: true }
            }),
            this.prisma.message.findUnique({
              where: { id: lastMessageId },
              select: { sentAt: true, createdAt: true }
            })
          ]);
          const currentTime = currentMsg?.sentAt || currentMsg?.createdAt;
          const newTime = newMsg?.sentAt || newMsg?.createdAt;
          if (currentTime && newTime && newTime <= currentTime) {
            return; // do not overwrite with older message
          }
        }
      }

      // Validate that the message exists before setting it as lastMessageId
      let validLastMessageId = lastMessageId;
      if (lastMessageId) {
        const messageExists = await this.prisma.message.findUnique({
          where: { id: lastMessageId },
          select: { id: true }
        });
        if (!messageExists) {
          this.logger.warn(
            `Message with ID ${lastMessageId} does not exist. Skipping lastMessageId update.`
          );
          validLastMessageId = undefined;
        }
      }

      const updatedConversation = await this.prisma.conversation.update({
        where: { id: conversationId },
        data: {
          lastMessage,
          lastMessageType: messageType,
          ...(validLastMessageId && { lastMessageId: validLastMessageId }) // only set if provided and valid
        },
        include: {
          contact: {
            select: { id: true, name: true, phoneNumber: true }
          }
        }
      });
  
      // Emit unified event
      this.eventEmitter.emit(
        `webhook.conversation.${conversationId}.update`,
        {
          type: 'conversation_update',
          conversationId,
          contactId: updatedConversation.contactId,
          lastMessage,
          lastMessageType: messageType,
          lastMessageId: validLastMessageId || updatedConversation.lastMessageId,
          updatedAt: updatedConversation.updatedAt?.toISOString(),
          contact: updatedConversation.contact
        }
      );
  
    } catch (error) {
      this.logger.error(
        `Failed to update lastMessage for conversation ${conversationId}: ${error.message}`
      );
    }
  }
  
  private async fetchTemplateByName(
    templateName: string
  ): Promise<WhatsAppTemplate> {
    try {
      const url = `${this.baseUrl}/${this.wabaId}/message_templates`;
      const response = await firstValueFrom(
        this.httpService.get(url, {
          headers: {
            Authorization: `Bearer ${this.systemToken}`
          }
        })
      );

      const templates = response?.data?.data;
      if (!Array.isArray(templates)) {
        throw new InternalServerErrorException(
          'Invalid response from Meta API'
        );
      }

      const template = templates.find((tpl) => tpl.name === templateName);
      if (!template) {
        throw new NotFoundException(
          `Template "${templateName}" not found on Meta`
        );
      }

      this.logger.log(`Fetched template ${templateName} from Meta API`, {
        template: template.name,
        components: template.components
      });

      return template;
    } catch (error) {
      this.logger.error(
        `Error fetching template "${templateName}" from Meta: ${error.message}`,
        error.stack
      );

      if (error instanceof NotFoundException) {
        throw error;
      }
      if (error.response?.status === 401) {
        throw new InternalServerErrorException(
          'Unauthorized: Invalid or expired WhatsApp token'
        );
      }
      if (error.response?.status === 400) {
        throw new InternalServerErrorException('Bad request to Meta API');
      }

      throw new InternalServerErrorException('Failed to fetch template');
    }
  }

  async SentTextMessage(
    contactId: string,
    content: string,
    conversationId: string,
    userId?: string
  ) {
    if (!contactId || !content || !conversationId) {
      throw new BadRequestException('Missing required parameters');
    }
    // Normalize userId input and resolve to a valid user id or leave undefined
    this.logger.log(`SentTextMessage called with userId: ${userId}`);
    let user;
    const normalizedUserId =
      userId === 'undefined' || userId === 'null' || userId?.trim?.() === ''
        ? undefined
        : userId;
    if (normalizedUserId) {
      user = await this.prisma.user.findUnique({
        where: { id: normalizedUserId }
      })
      if (user) {
        user = user.id
      } else {
        user = null
      }
    }

    const contact = await this.prisma.contact.findUnique({
      where: { id: contactId }
    });
    if (!contact) {
      this.logger.error(`No contact found with id: ${contactId}`);
      throw new NotFoundException('No contact found with this id');
    }
    if (!contact.phoneNumber || !/^\+?\d{10,15}$/.test(contact.phoneNumber)) {
      this.logger.error(`Invalid phone number for contact: ${contactId}`);
      throw new BadRequestException('Invalid or missing phone number');
    }

    const result = await this.prisma.$transaction(async (prisma) => {
      const baseData: any = {
        content,
        direction: 'OUTBOUND',
        conversationId,
        status: 'PENDING',
        messageType: 'TEXT'
      };

      // Only include senderId when we have a valid user id; otherwise omit
      if (user) {
        baseData.senderId = user;
      }

      const savedMessage = await prisma.message.create({
        data: baseData
      });

      await this.updateConversationLastMessage(conversationId, content, 'TEXT',savedMessage?.id);

      return savedMessage;
    });

    try {
      const response = await firstValueFrom(
        this.httpService.post(
          `${this.baseUrl}/${this.phoneId}/messages`,
          {
            messaging_product: 'whatsapp',
            to: contact.phoneNumber,
            type: 'text',
            text: { body: content }
          },
          {
            headers: { Authorization: `Bearer ${this.systemToken}` }
          }
        )
      );

      if (!response?.data?.messages?.[0]?.id) {
        this.logger.error(
          `Invalid WhatsApp API response: ${JSON.stringify(response.data)}`
        );
        throw new InternalServerErrorException(
          'Failed to retrieve WhatsApp message ID'
        );
      }

      const whatsappMessageId = response.data.messages[0].id;

      await this.prisma.message.update({
        where: { id: result.id },
        data: {
          externalId: whatsappMessageId,
          status: 'SENT',
          messageType: 'TEXT'
        }
      });

      this.logger.log(
        `Successfully sent message ${result.id} to ${contact.phoneNumber} with WhatsApp ID ${whatsappMessageId}`
      );

      // Emit outbound new-message event for chat and list updates
      this.eventEmitter.emit(`webhook.message.${conversationId}.new`, {
        id: result.id,
        conversationId,
        contactId: contact.id,
        phoneNumber: contact.phoneNumber,
        messageType: MessageType.TEXT,
        content,
        direction: 'OUTBOUND',
        status: MessageStatus.SENT,
        createdAt: new Date().toISOString(),
        externalId: whatsappMessageId
      });

      return {
        success: true,
        messageId: result.id,
        whatsappMessageId
      };
    } catch (error) {
      const errorMessage = this.extractErrorMessage(error);
      this.logger.error(
        `Failed to send message to ${contact.phoneNumber}: ${errorMessage}`
      );

      await this.prisma.message.update({
        where: { id: result.id },
        data: { status: 'FAILED', messageType: 'TEXT' }
      });

      throw new InternalServerErrorException(
        `Failed to send message: ${errorMessage}`
      );
    }
  }

  async sendMediaMessage(
    contactId: string,
    file: Express.Multer.File,
    mediaType: 'image' | 'video' | 'document' | 'audio',
    conversationId: string,
    userId: string
  ) {
    const getMessageTypeEnum = (type: string): MessageType => {
      switch (type) {
        case 'image':
          return MessageType.IMAGE;
        case 'video':
          return MessageType.VIDEO;
        case 'document':
          return MessageType.DOCUMENT;
        case 'audio':
          return MessageType.AUDIO;
        default:
          throw new BadRequestException('Invalid media type');
      }
    };

    if (!contactId || !file || !conversationId || !userId) {
      throw new BadRequestException('Missing required parameters');
    }

    const contact = await this.prisma.contact.findUnique({
      where: { id: contactId }
    });
    if (!contact) {
      this.logger.error(`No contact found with id: ${contactId}`);
      throw new NotFoundException('No contact found with this id');
    }
    if (!contact.phoneNumber || !/^\+?\d{10,15}$/.test(contact.phoneNumber)) {
      this.logger.error(`Invalid phone number for contact: ${contactId}`);
      throw new BadRequestException('Invalid or missing phone number');
    }

    let uploadedFileUrl: string;
    try {
      const saved = await this.fileUploadService.saveBufferToLocal(
        file,
        'messages'
      );

      uploadedFileUrl = `https://api.broadcast.theark.ae${saved.url}`;
    } catch (uploadError) {
      this.logger.error(`Failed to upload file: ${uploadError.message}`);
      throw new InternalServerErrorException('Failed to upload media file');
    }

    const messageTypeEnum = getMessageTypeEnum(mediaType);

    const result = await this.prisma.$transaction(async (prisma) => {
      const savedMessage = await prisma.message.create({
        data: {
          content: uploadedFileUrl,
          direction: 'OUTBOUND',
          conversationId,
          senderId: userId,
          status: 'PENDING',
          messageType: messageTypeEnum
        }
      });

      await this.updateConversationLastMessage(
        conversationId,
        uploadedFileUrl,
        messageTypeEnum,
        savedMessage?.id
      );

      return savedMessage;
    });

    try {
      const response = await firstValueFrom(
        this.httpService.post(
          `${this.baseUrl}/${this.phoneId}/messages`,
          {
            messaging_product: 'whatsapp',
            to: contact.phoneNumber,
            type: mediaType,
            [mediaType]: { link: uploadedFileUrl }
          },
          { headers: { Authorization: `Bearer ${this.systemToken}` } }
        )
      );

      if (!response?.data?.messages?.[0]?.id) {
        this.logger.error(
          `Invalid WhatsApp API response: ${JSON.stringify(response.data)}`
        );
        throw new InternalServerErrorException(
          'Failed to retrieve WhatsApp message ID'
        );
      }

      const whatsappMessageId = response.data.messages[0].id;

      await this.prisma.message.update({
        where: { id: result.id },
        data: {
          externalId: whatsappMessageId,
          status: 'SENT',
          messageType: messageTypeEnum
        }
      });

      this.logger.log(
        `✅ Sent media message ${result.id} to ${contact.phoneNumber} (WA ID: ${whatsappMessageId})`
      );

      // Emit outbound new-message event for chat and list updates
      this.eventEmitter.emit(`webhook.message.${conversationId}.new`, {
        id: result.id,
        conversationId,
        contactId: contact.id,
        phoneNumber: contact.phoneNumber,
        messageType: messageTypeEnum,
        content: uploadedFileUrl,
        direction: 'OUTBOUND',
        status: MessageStatus.SENT,
        createdAt: new Date().toISOString(),
        externalId: whatsappMessageId
      });

      return { success: true, messageId: result.id, whatsappMessageId };
    } catch (error) {
      const errorMessage = this.extractErrorMessage(error);
      this.logger.error(
        `❌ Failed to send media message to ${contact.phoneNumber}: ${errorMessage}`
      );

      await this.prisma.message.update({
        where: { id: result.id },
        data: { status: 'FAILED', messageType: messageTypeEnum }
      });

      throw new InternalServerErrorException(
        `Failed to send media message: ${errorMessage}`
      );
    }
  }


  async sendSingleTemplateMessage({
    contactId,
    templateName,
    userId
  }: {
    contactId: string,
    templateName: string,
    userId?: string
  }) {
    try {

      const contact = await this.prisma.contact.findUnique({
        where: { id: contactId }
      });
      if (!contact) {
        throw new Error(`Contact not found: ${contactId}`);
      }
      const conversation = await this.getOrCreateConversation(contact.id);
      // const template = await this.prisma.template.findFirst({
      //   where: { name: templateName }
      // });
      // if (!template) {
      //   throw new Error(`Template not found: ${templateName}`);
      // }
      const template = await this.fetchTemplateByName(templateName);
     
  
      const components = await this.prepareTemplateComponents(
        template,
        contact,
        template.name
      );

      const savedMessage = await this.prisma.message.create({
        data: {
          conversationId: conversation.id,
          content: this.createMessageContent(template, contact),
          status: 'PENDING',
          direction: 'OUTBOUND',
          senderId: userId || undefined,
          messageType: 'TEMPLATE'
        }
      });

      const response = await this.sendWhatsAppMessage(
        contact.phoneNumber,
        template.name,
        components,
        template.language_code || 'en_US'
      );

      const whatsappMessageId = response.data?.messages?.[0]?.id;
      await this.markMessageSent(savedMessage.id, whatsappMessageId);

      this.eventEmitter.emit(`webhook.message.${conversation.id}.new`, {
        id: savedMessage.id,
        conversationId: conversation.id,
        contactId: contact.id,
        phoneNumber: contact.phoneNumber,
        messageType: 'TEMPLATE',
        content: this.createMessageContent(template, contact),
        direction: 'OUTBOUND',
        status: 'SENT',
        createdAt: new Date().toISOString(),
        externalId: whatsappMessageId
      });

      await this.updateConversationLastMessage(
        conversation.id,
        this.createMessageContent(template, contact),
        'TEMPLATE',
        savedMessage?.id
      );

      return {
        success: true,
        messageId: savedMessage.id,
        whatsappMessageId
      };
    } catch (error) {
      const errorMessage = this.extractErrorMessage(error);
      this.logger.error(
        `Failed to send single template message to contact ${contactId}: ${errorMessage}`
      );
      if (error?.savedMessageId) {
        await this.markMessageFailed(error.savedMessageId).catch(() => {});
      }
      throw new InternalServerErrorException(
        `Failed to send single template message: ${errorMessage}`
      );
    }
  }
  async sendInteractiveMessage({
    contactId,
    interactiveData,
    userId,
  }: {
    contactId: string,
    interactiveData: any
    userId?: string,
  }) {
    try {
      if (!contactId || !interactiveData) {
        throw new BadRequestException('Missing required parameters');
      }

      const contact = await this.prisma.contact.findUnique({
        where: { id: contactId }
      });
      if (!contact) {
        throw new NotFoundException(`Contact not found: ${contactId}`);
      }

      if (!contact.phoneNumber || !/^\+?\d{10,15}$/.test(contact.phoneNumber)) {
        throw new BadRequestException('Invalid or missing phone number');
      }

      const conversation = await this.getOrCreateConversation(contact.id);

      if (!interactiveData.type || !interactiveData.action) {
        throw new BadRequestException('Invalid interactive data structure');
      }

      const savedMessage = await this.prisma.message.create({
        data: {
          conversationId: conversation.id,
          content: JSON.stringify(interactiveData),
          status: 'PENDING',
          direction: 'OUTBOUND',
          senderId: userId || undefined,
          messageType: MessageType.INTERACTIVE 
        }
      });

      const payload = {
        messaging_product: 'whatsapp',
        to: contact.phoneNumber,
        type: 'interactive',
        interactive: interactiveData
      };

      const response = await firstValueFrom(
        this.httpService.post(
          `${this.baseUrl}/${this.phoneId}/messages`,
          payload,
          {
            headers: {
              Authorization: `Bearer ${this.systemToken}`,
              'Content-Type': 'application/json'
            }
          }
        )
      );

      if (!response?.data?.messages?.[0]?.id) {
        throw new InternalServerErrorException(
          'Failed to retrieve WhatsApp message ID'
        );
      }

      const whatsappMessageId = response.data.messages[0].id;

      await this.prisma.message.update({
        where: { id: savedMessage.id },
        data: {
          externalId: whatsappMessageId,
          status: 'SENT',
          sentAt: new Date()
        }
      });

      await this.updateConversationLastMessage(
        conversation.id,
        'Interactive Message',
        MessageType.INTERACTIVE, // Use proper enum value
        savedMessage.id
      );

      this.eventEmitter.emit(`webhook.message.${conversation.id}.new`, {
        id: savedMessage.id,
        conversationId: conversation.id,
        contactId: contact.id,
        phoneNumber: contact.phoneNumber,
        messageType: MessageType.INTERACTIVE, // Fix typo and use proper enum
        content: JSON.stringify(interactiveData),
        direction: 'OUTBOUND',
        status: 'SENT',
        createdAt: new Date().toISOString(),
        externalId: whatsappMessageId
      });

      this.logger.log(
        `Successfully sent interactive message ${savedMessage.id} to ${contact.phoneNumber}`
      );

      return {
        success: true,
        messageId: savedMessage.id,
        whatsappMessageId
      };
    } catch (error) {
      const errorMessage = this.extractErrorMessage(error);
      this.logger.error(
        `Failed to send interactive message to contact ${contactId}: ${errorMessage}`
      );
      throw new InternalServerErrorException(
        `Failed to send interactive message: ${errorMessage}`
      );
    }
  }
  async findMessageById (messageId:string) {
    return await this.prisma.message.findUnique({
      where: { id: messageId },
      include: {
        conversation: {
          include: {
            contact: true
          }
        }
      }
    });
  }

  //!! third party integrations
  async sendWhatsappAlert(templateName: string, phoneNumber: string, name: string) { 
    let contact = await this.findContactByPhoneNumber(phoneNumber);
    if (!contact) {
      contact = await this.createContact(phoneNumber, name);
    }
    await this.sendSingleTemplateMessage({
      contactId: contact.id,
      templateName: templateName,
      userId: this.sytemUserId 
    });
  }
  private async findContactByPhoneNumber(phoneNumber: string) {
    return await this.prisma.contact.findUnique({
      where: { phoneNumber }
    });
  }
  private async createContact(phoneNumber: string, name: string) {
    return await this.prisma.contact.create({
      data: { phoneNumber, name }
    });
  }

}