import { BookingService } from './../ai/booking.service';
import { Injectable, Logger, Inject, forwardRef } from '@nestjs/common';
import {
  MessageStatus,
  MessageDirection,
  MessageType,
  CampaignStatus,
  CampaignRecipientStatus
} from '@prisma/client';
import { PrismaService } from 'src/prisma/prisma.service';
import axios from 'axios';
import { WebhookGateway } from './webhook.gateway';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { WebhookUtility } from './utility.webhook';
import { AiService } from '../ai/ai.service';
import { MessageService } from '../messaging/messaging.service';
import { ConfigService } from '@nestjs/config';
import {
  WebhookValue,
  WhatsAppContact,
  WhatsAppInteractive,
  WhatsAppMessage,
  WhatsAppStatus
} from './types';
import { SettingsService } from '../settings/settings.service';

@Injectable()
export class WebhookService {
  private readonly logger = new Logger(WebhookService.name);
  private readonly rateLimitMap = new Map<
    string,
    { count: number; resetTime: number }
  >();
  private readonly rateLimitWindow = 60000; // 1 minute
  private readonly rateLimitMax = 5; // Max 5 AI replies per conversation per minute

  constructor(
    private readonly prisma: PrismaService,
    private readonly webhookGateway: WebhookGateway,
    private readonly eventEmitter: EventEmitter2,
    private readonly webhookUtility: WebhookUtility,
    private readonly bookingService: BookingService,
    private readonly aiService: AiService,
    private readonly settingService: SettingsService,
    @Inject(forwardRef(() => MessageService))
    private readonly messageService: MessageService,
    private readonly configService: ConfigService
  ) {}

  async processWebhook(payload: any) {
    try {
      // this.logger.log(
      //   'Processing webhook payload:',
      //   JSON.stringify(payload, null, 2)
      // );

      const entry = payload?.entry?.[0];
      if (!entry) {
        return;
      }

      const change = entry?.changes?.[0];
      if (!change) {
        this.logger.warn('No changes found in webhook entry');
        return;
      }

      const value: WebhookValue = change?.value;
      if (!value) {
        this.logger.warn('No value found in webhook change');
        return;
      }

      if (value.messages && value.messages.length > 0) {
        for (const message of value.messages) {
          await this.handleIncomingMessage(value, message);
        }
      }

      if (value.statuses && value.statuses.length > 0) {
        for (const status of value.statuses) {
          await this.handleStatusUpdate(status);
        }
      }

      if (!value.messages && !value.statuses) {
        // this.logger.log('Webhook received but no messages or statuses found');
      }
    } catch (error) {
      // this.logger.error('Error processing webhook:', error);
      throw error;
    }
  }

  async handleIncomingMessage(value: WebhookValue, message: WhatsAppMessage) {
    try {
      const phoneNumber = message.from;
      const messageType = message.type?.toLowerCase();

      let content: string | null = null;

      if (['image', 'video', 'audio', 'document'].includes(messageType)) {
        const mediaData = message[messageType as keyof WhatsAppMessage] as any;
        if (mediaData?.id) {
          try {
            content = await this.webhookUtility.downloadMedia(mediaData.id);
            // this.logger.log(`Media downloaded for ${messageType}: ${content}`);
          } catch (error) {
            // this.logger.error(
            //   `Failed to download ${messageType} media:`,
            //   error
            // );
            content = `[${messageType}] Failed to download media`;
          }
        } else {
          content = `[${messageType}] No media ID provided`;
        }
      } else {
        content = this.extractMessageContent(message);
      }

      if (!content) {
        this.logger.warn(
          `Could not extract content from ${messageType} message`
        );
        return;
      }

      const contact = await this.findOrCreateContact(
        phoneNumber,
        value.contacts
      );

      // Ensure a conversation exists but do not modify unreadCount yet
      const conversation = await this.prisma.conversation.upsert({
        where: { contactId: contact.id },
        update: {},
        create: { contactId: contact.id, unreadCount: 0 }
      });

      const existingMessage = await this.prisma.message.findFirst({
        where: { externalId: message.id }
      });

      if (existingMessage) {
        // Duplicate webhook delivery; skip without changing unreadCount
        return;
      }

      const savedMessage = await this.prisma.message.create({
        data: {
          conversationId: conversation.id,
          content: content, // Store media URL or text content
          status: MessageStatus.DELIVERED,
          direction: MessageDirection.INBOUND,
          messageType: this.mapMessageType(messageType),
          externalId: message.id,
          sentAt: new Date(parseInt(message.timestamp) * 1000)
        }
      });

      // Log interactive message processing
      if (messageType === 'interactive') {
        this.logger.log(
          `Interactive message stored as TEXT: "${content}" (originalType: ${messageType})`
        );
      }

      const unreadCount = await this.prisma.message.count({
        where: {
          conversationId: conversation.id,
          readAt: null,
          direction: MessageDirection.INBOUND
        }
      });

      await this.updateConversationLastMessage(
        conversation.id,
        content,
        this.mapMessageType(messageType),
        savedMessage.id,
        unreadCount
      );

      await this.handleAIAutoReply(
        conversation?.id,
        contact.id,
        content,
        messageType
      );

      const messagePayload = {
        id: savedMessage.id,
        conversationId: conversation.id,
        contactId: contact.id,
        phoneNumber: phoneNumber,
        messageType: this.mapMessageType(messageType),
        content: content,
        direction: MessageDirection.INBOUND,
        status: MessageStatus.DELIVERED,
        createdAt: savedMessage.sentAt?.toISOString(),
        externalId: message.id,
        unReadCount: unreadCount
      };
      this.eventEmitter.emit(
        `webhook.message.${conversation.id}.new`,
        messagePayload
      );

      this.webhookGateway.sendStatusUpdateToRoom(
        `webhook-incoming-${conversation.id}`,
        {
          type: 'incoming_message',
          messageId: savedMessage.id,
          contactId: contact.id,
          phoneNumber: phoneNumber,
          messageType: messageType,
          content: content,
          timestamp: savedMessage.sentAt?.toISOString(),
          unreadCount: unreadCount
        },
        'incoming'
      );
    } catch (error) {
      // this.logger.error(
      //   `Error handling incoming message from ${message.from}:`,
      //   error
      // );
    }
  }

  private async updateConversationLastMessage(
    conversationId: string,
    message: string,
    messageType: MessageType,
    lastMessageId: string,
    unreadCount?: number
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
          // For text messages, show the actual content
          // This includes interactive message replies which are now mapped to TEXT
          lastMessage = message;
          break;
        default:
          lastMessage = message || `${messageType} Message`;
          break;
      }

      // Guard: only update if the new message is newer than the current lastMessageId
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
          // Older or equal message; do not overwrite lastMessage fields
          // Still update unreadCount if provided
          if (typeof unreadCount === 'number') {
            const updatedConversation = await this.prisma.conversation.update({
              where: { id: conversationId },
              data: { unreadCount },
              include: {
                contact: { select: { id: true, name: true, phoneNumber: true } }
              }
            });
            this.webhookGateway.server
              .to('webhook-conversations')
              .emit('conversation.update', {
                conversationId,
                lastMessage: updatedConversation.lastMessage,
                lastMessageType: updatedConversation.lastMessageType,
                updatedAt: updatedConversation.updatedAt?.toISOString(),
                contactId: updatedConversation.contact?.id,
                phoneNumber: updatedConversation.contact?.phoneNumber,
                contactName:
                  updatedConversation.contact?.name || 'Unknown Contact',
                unreadCount: updatedConversation.unreadCount
              });
          }
          return;
        }
      }

      // Validate that the lastMessageId exists in the messages table before updating
      const messageExists = await this.prisma.message.findUnique({
        where: { id: lastMessageId }
      });
      if (!messageExists) {
        this.logger.warn(
          `Message with id ${lastMessageId} does not exist. Skipping lastMessageId update.`
        );
        // Skip updating the lastMessageId to avoid foreign key constraint violation
        const updateData: any = {
          lastMessage,
          lastMessageType: messageType,
          ...(typeof unreadCount === 'number' ? { unreadCount } : {})
        };

        const updatedConversation = await this.prisma.conversation.update({
          where: { id: conversationId },
          data: updateData,
          include: {
            contact: {
              select: {
                id: true,
                name: true,
                phoneNumber: true
              }
            }
          }
        });
        this.webhookGateway.server
          .to('webhook-conversations')
          .emit('conversation.update', {
            conversationId,
            lastMessage,
            lastMessageType: messageType,
            updatedAt: updatedConversation.updatedAt?.toISOString(),
            contactId: updatedConversation.contact?.id,
            phoneNumber: updatedConversation.contact?.phoneNumber,
            contactName: updatedConversation.contact?.name || 'Unknown Contact',
            unreadCount: updatedConversation.unreadCount
          });
        return;
      }

      const updatedConversation = await this.prisma.conversation.update({
        where: { id: conversationId },
        data: {
          lastMessage,
          lastMessageType: messageType,
          lastMessageId: lastMessageId,
          ...(typeof unreadCount === 'number' ? { unreadCount } : {})
        },
        include: {
          contact: {
            select: {
              id: true,
              name: true,
              phoneNumber: true
            }
          }
        }
      });
      this.webhookGateway.server
        .to('webhook-conversations')
        .emit('conversation.update', {
          conversationId,
          lastMessage,
          lastMessageType: messageType,
          updatedAt: updatedConversation.updatedAt?.toISOString(),
          contactId: updatedConversation.contact?.id,
          phoneNumber: updatedConversation.contact?.phoneNumber,
          contactName: updatedConversation.contact?.name || 'Unknown Contact',
          unreadCount: updatedConversation.unreadCount
        });
    } catch (error) {
      this.logger.error(
        `Failed to update lastMessage for conversation ${conversationId}: ${error.message}`
      );
    }
  }

  private async handleStatusUpdate(status: WhatsAppStatus) {
    try {
      const messageId = status.id;
      const newStatus = this.mapStatus(status.status);
      const timestamp = new Date(parseInt(status.timestamp) * 1000);

      if (!newStatus) {
        return;
      }

      const message = await this.prisma.message.findFirst({
        where: { externalId: messageId },
        include: {
          conversation: {
            include: { contact: true }
          }
        }
      });

      if (!message) {
        return;
      }

      await this.prisma.message.update({
        where: { id: message.id },
        data: {
          status: newStatus,
          ...(newStatus === MessageStatus.READ && { readAt: timestamp }),
          ...(newStatus === MessageStatus.DELIVERED && {
            deliveredAt: timestamp
          })
        }
      });

      const unreadCount = await this.prisma.message.count({
        where: {
          conversationId: message.conversationId,
          readAt: null,
          direction: MessageDirection.INBOUND
        }
      });

      const updatedConversation = await this.prisma.conversation.update({
        where: { id: message.conversationId },
        data: { unreadCount },
        include: {
          contact: {
            select: { id: true, name: true, phoneNumber: true }
          }
        }
      });

      if (message.campaignId) {
        await this.updateCampaignRecipientStatus(
          message.campaignId,
          message.conversation.contactId,
          newStatus
        );
      }

      const statusPayload = {
        type: 'status_update',
        messageId: message.id,
        externalId: messageId,
        contactId: message.conversation.contactId,
        conversationId: message.conversation.id,
        campaignId: message.campaignId,
        status: newStatus,
        timestamp: timestamp.toISOString(),
        unreadCount: updatedConversation.unreadCount // Include unreadCount
      };
      this.eventEmitter.emit(
        `webhook.status.${message.conversation.id}.update`,
        statusPayload
      );
      // this.logger.log(`Emitted webhook.status.${message.conversation.id}.update:`, JSON.stringify(statusPayload, null, 2));

      this.webhookGateway.server
        .to('webhook-conversations')
        .emit('conversation.update', {
          conversationId: message.conversation.id,
          lastMessage: updatedConversation.lastMessage,
          lastMessageType: updatedConversation.lastMessageType,
          updatedAt: updatedConversation.updatedAt?.toISOString(),
          contactId: updatedConversation.contact?.id,
          phoneNumber: updatedConversation.contact?.phoneNumber,
          contactName: updatedConversation.contact?.name || 'Unknown Contact',
          unreadCount: updatedConversation.unreadCount
        });

      this.webhookGateway.sendStatusUpdateToRoom(
        `webhook-status-${message.conversation.id || 'general'}`,
        statusPayload,
        'status'
      );
    } catch (error) {
      this.logger.error(
        `Error handling status update for ${status.id}:`,
        error
      );
    }
  }

  async markMessagesAsRead(conversationId: string) {
    try {
      // Update all unread inbound messages to set readAt and status
      await this.prisma.message.updateMany({
        where: {
          conversationId,
          readAt: null,
          direction: MessageDirection.INBOUND
        },
        data: {
          readAt: new Date(),
          status: MessageStatus.READ
        }
      });

      // Recalculate unread count
      const unreadCount = await this.prisma.message.count({
        where: {
          conversationId,
          readAt: null,
          direction: MessageDirection.INBOUND
        }
      });

      await this.prisma.conversation.updateMany({
        where: { id: conversationId },
        data: { unreadCount }
      });

      const updatedConversation = await this.prisma.conversation.findUnique({
        where: { id: conversationId },
        include: {
          contact: {
            select: { id: true, name: true, phoneNumber: true }
          }
        }
      });

      if (!updatedConversation) {
        this.logger.warn(`Conversation ${conversationId} not found`);
        return;
      }

      this.webhookGateway.server
        .to('webhook-conversations')
        .emit('conversation.update', {
          conversationId,
          lastMessage: updatedConversation.lastMessage,
          lastMessageType: updatedConversation.lastMessageType,
          updatedAt: updatedConversation.updatedAt?.toISOString(),
          contactId: updatedConversation.contact?.id,
          phoneNumber: updatedConversation.contact?.phoneNumber,
          contactName: updatedConversation.contact?.name || 'Unknown Contact',
          unreadCount: updatedConversation.unreadCount
        });
    } catch (error: any) {
      this.logger.error(
        `Failed to mark messages as read for conversation ${conversationId}: ${error.message}`
      );
    }
  }
  private async findOrCreateContact(
    phoneNumber: string,
    contacts?: WhatsAppContact[]
  ) {
    const existingContact = await this.prisma.contact.findUnique({
      where: { phoneNumber }
    });

    if (existingContact) {
      return existingContact;
    }

    const contactInfo = contacts?.find((c) => c.wa_id === phoneNumber);

    return this.prisma.contact.create({
      data: {
        phoneNumber,
        name: contactInfo?.profile?.name || 'Unknown'
      }
    });
  }

  private extractMessageContent(message: WhatsAppMessage): string | null {
    switch (message.type?.toLowerCase()) {
      case 'text':
        return message.text?.body || null;
      case 'location':
        const location = message.location;
        return `[Location] ${location?.name || 'Location'}: ${location?.latitude}, ${location?.longitude}`;
      case 'contacts':
        const contactList = message.contacts
          ?.map((c) => c.name.formatted_name)
          .join(', ');
        return `[Contacts] ${contactList || 'Contact(s)'}`;
      case 'button':
        return `[Button] ${message.button?.text || 'Button response'}`;
      case 'interactive':
        if (message.interactive?.button_reply) {
          // Return the button ID if available, otherwise the title
          const buttonId = message.interactive.button_reply.id;
          const buttonText = message.interactive.button_reply.title;
          this.logger.log(
            `Interactive button reply processed: ID="${buttonId}", Title="${buttonText}"`
          );
          // Return the ID if available, otherwise the title
          return buttonId || buttonText;
        }
        if (message.interactive?.list_reply) {
          // Extract user selection from interactive list and return both ID and title
          const selection = message.interactive.list_reply;

          const uuidPattern =
            /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

          let content: string;
          if (selection.id && uuidPattern.test(selection.id)) {
            // This is an actual API slot ID (UUID), include it prominently
            content = `${selection.id}|${selection.title}`;
            this.logger.log(
              `Interactive list reply with UUID slot ID: ID="${selection.id}", Title="${selection.title}"`
            );
          } else if (selection.id) {
            // This is some other ID format
            content = `${selection.id}|${selection.title}`;
            this.logger.log(
              `Interactive list reply processed: ID="${selection.id}", Title="${selection.title}"`
            );
          } else {
            // No ID available, just use title
            content = selection.title;
            this.logger.log(
              `Interactive list reply without ID: Title="${selection.title}"`
            );
          }

          return content;
        }
        this.logger.log('Unknown interactive message type');
        return 'Interactive selection';
      default:
        return null; // Media messages handled separately
    }
  }

  private async updateCampaignRecipientStatus(
    campaignId: string,
    contactId: string,
    status: MessageStatus
  ) {
    try {
      const recipient = await this.prisma.campaignRecipient.findFirst({
        where: {
          campaignId,
          contactId
        }
      });

      if (recipient) {
        await this.prisma.campaignRecipient.update({
          where: { id: recipient.id },
          data: {
            status: this.mapRecipientStatus(status),
            ...(status === MessageStatus.READ && { readAt: new Date() }),
            ...(status === MessageStatus.DELIVERED && {
              deliveredAt: new Date()
            })
          }
        });
      }
    } catch (error) {
      this.logger.error(`Error updating campaign recipient status:`, error);
    }
  }

  private mapStatus(metaStatus: string): MessageStatus | null {
    switch (metaStatus?.toLowerCase()) {
      case 'sent':
        return MessageStatus.SENT;
      case 'delivered':
        return MessageStatus.DELIVERED;
      case 'read':
        return MessageStatus.READ;
      case 'failed':
        return MessageStatus.FAILED;
      default:
        this.logger.warn(`Unknown Meta ventreta: ${metaStatus}`);
        return null;
    }
  }

  private mapMessageType(type: string): MessageType {
    switch (type?.toLowerCase()) {
      case 'text':
        return MessageType.TEXT;
      case 'image':
        return MessageType.IMAGE;
      case 'video':
        return MessageType.VIDEO;
      case 'document':
        return MessageType.DOCUMENT;
      case 'audio':
        return MessageType.AUDIO;
      case 'location':
      case 'contacts':
        return MessageType.TEXT;
      case 'button':
      case 'interactive':
        // Interactive message replies should be stored as TEXT messages
        // since they contain user selections that are processed as text
        return MessageType.TEXT;
      default:
        return MessageType.TEXT;
    }
  }

  private mapRecipientStatus(
    messageStatus: MessageStatus
  ): CampaignRecipientStatus {
    switch (messageStatus) {
      case MessageStatus.SENT:
        return CampaignRecipientStatus.DELIVERED; // Map SENT to DELIVERED for campaigns
      case MessageStatus.DELIVERED:
        return CampaignRecipientStatus.DELIVERED;
      case MessageStatus.READ:
        return CampaignRecipientStatus.VIEWED;
      case MessageStatus.FAILED:
        return CampaignRecipientStatus.FAILED;
      default:
        return CampaignRecipientStatus.READY_TO_SEND;
    }
  }

  // Campaign Progress Tracking Methods
  async trackCampaignProgress(
    campaignId: string,
    totalRecipients: number,
    processed: number,
    succeeded: number,
    failed: number,
    status: CampaignStatus,
    elapsedSeconds?: number,
    avgDeliveryTime?: string
  ) {
    try {
      const progressData = {
        campaignId,
        totalRecipients,
        processed,
        succeeded,
        failed,
        status,
        ...(elapsedSeconds !== undefined && { elapsedSeconds }),
        ...(avgDeliveryTime && { avgDeliveryTime })
      };

      // Send progress update to campaign room
      this.webhookGateway.sendCampaignProgressUpdate(
        `campaign-${campaignId}`,
        progressData,
        'progress'
      );

      // this.logger.log(`Campaign progress update for ${campaignId}:`, progressData);
    } catch (error) {
      this.logger.error(
        `Error tracking campaign progress for ${campaignId}:`,
        error
      );
    }
  }

  async notifyCampaignStatus(
    campaignId: string,
    status: CampaignStatus,
    data: any,
    eventType: 'queued' | 'start' | 'progress' | 'complete' | 'error'
  ) {
    try {
      const statusData = {
        campaignId,
        status,
        ...data
      };

      this.webhookGateway.sendCampaignStatusUpdate(
        `campaign-${campaignId}`,
        statusData,
        eventType
      );

      // this.logger.log(`Campaign status update for ${campaignId} (${eventType}):`, statusData);
    } catch (error) {
      this.logger.error(
        `Error notifying campaign status for ${campaignId}:`,
        error
      );
    }
  }

  async notifyRecipientUpdate(
    campaignId: string,
    recipientId: string,
    contactId: string,
    status: 'SENT' | 'FAILED' | 'DELIVERED' | 'READ' | 'PENDING',
    processed: number,
    total: number,
    succeeded: number,
    failed: number
  ) {
    try {
      const updateData = {
        campaignId,
        recipientId,
        contactId,
        status,
        processed,
        total,
        succeeded,
        failed,
        timestamp: new Date().toISOString()
      };

      this.webhookGateway.sendRecipientUpdate(
        `campaign-${campaignId}`,
        updateData,
        'recipient-update'
      );

      // this.logger.log(`Recipient update for campaign ${campaignId}: ${recipientId} -> ${status}`);
    } catch (error) {
      this.logger.error(
        `Error notifying recipient update for campaign ${campaignId}:`,
        error
      );
    }
  }

  async notifyRecipientStatus(
    campaignId: string,
    recipientId: string,
    contactId: string,
    status: 'SENT' | 'FAILED' | 'DELIVERED' | 'READ',
    messageId?: string,
    error?: string,
    deliveryTime?: string
  ) {
    try {
      const statusData = {
        campaignId,
        recipientId,
        contactId,
        status,
        ...(messageId && { messageId }),
        ...(error && { error }),
        ...(deliveryTime && { deliveryTime })
      };

      this.webhookGateway.sendRecipientStatusUpdate(
        `campaign-${campaignId}`,
        statusData,
        'recipient-status'
      );

      // this.logger.log(`Recipient status update for campaign ${campaignId}:`, statusData);
    } catch (error) {
      this.logger.error(
        `Error notifying recipient status for campaign ${campaignId}:`,
        error
      );
    }
  }

  async handleAIAutoReply(
    conversationId: string,
    contactId: string,
    messageContent: string,
    messageType: string
  ) {
    const canAiReply = await this.settingService.canBotReply();
    if (!canAiReply) {
      this.logger.debug(`AI auto-reply is disabled`);
      return;
    }

    try {
      // Check if AI auto-reply is enabled
      const aiConfig = this.configService.get('app.aiAutoReply');
      this.logger.debug(`AI auto-reply config: ${JSON.stringify(aiConfig)}`);

      // Support text and interactive message types (including button replies)
      if (!['text', 'interactive', 'button_reply'].includes(messageType)) {
        this.logger.debug(`Unsupported message type: ${messageType}`);
        return;
      }

      if (messageContent.length < 2) {
        this.logger.debug('Message content too short, skipping');
        return;
      }

      // Check for existing active booking session FIRST
      const existingSession = await this.prisma.bookingSession.findFirst({
        where: {
          contactId,
          conversationId,
          bookingComplete: false,
          expiresAt: { gt: new Date() }
        },
        orderBy: { updatedAt: 'desc' }
      });

      const currentBookingStep = existingSession?.step || null;

      // Fetch recent messages for conversation context
      const recentMessages = await this.prisma.message.findMany({
        where: {
          conversationId,
          messageType: { in: ['TEXT', 'INTERACTIVE'] }
        },
        orderBy: { sentAt: 'desc' },
        take: aiConfig.maxContextMessages || 20,
        select: {
          content: true,
          direction: true,
          messageType: true,
          sentAt: true
        }
      });

      // Build conversation context (limit to 4000 characters)
      const conversationContext = recentMessages
        .reverse()
        .map(
          (msg) =>
            `${msg.direction === 'INBOUND' ? 'User' : 'Assistant'}: ${msg.content}`
        )
        .join('\n')
        .slice(0, 4000);

      // Get contact information
      const contact = await this.prisma.contact.findUnique({
        where: { id: contactId },
        select: {
          name: true,
          phoneNumber: true,
          lastBookingDetailsJson: true,
          lastBookingSummary: true
        }
      });

      // Build enhanced context
      let enhancedContext = contact
        ? `Contact: ${contact.name || 'Unknown'} (${contact.phoneNumber})\n`
        : `Contact: Unknown\n`;

      // Validate and parse lastBookingDetailsJson
      let lastBookingDetails = {};
      if (contact?.lastBookingDetailsJson) {
        try {
          lastBookingDetails =
            typeof contact.lastBookingDetailsJson === 'string'
              ? JSON.parse(contact.lastBookingDetailsJson)
              : contact.lastBookingDetailsJson;
          if (Object.keys(lastBookingDetails).length === 0) {
            this.logger.debug(
              'Empty lastBookingDetailsJson, treating as new user'
            );
          }
        } catch (error) {
          this.logger.warn(
            'Invalid lastBookingDetailsJson, initializing empty',
            {
              error,
              lastBookingDetailsJson: contact.lastBookingDetailsJson
            }
          );
          lastBookingDetails = {};
        }
      }

      if (contact?.lastBookingDetailsJson || contact?.lastBookingSummary) {
        enhancedContext += `\nLast Booking:\n`;
        if (contact.lastBookingSummary) {
          enhancedContext += `Summary: ${contact.lastBookingSummary}\n`;
        }
        enhancedContext += `Details: ${JSON.stringify(lastBookingDetails)}\n`;
      }
      enhancedContext += `\nConversation History:\n${conversationContext}`;
      this.logger.debug('Built AI context', { enhancedContext });

      let aiResponse;
      let shouldHandleBooking = false;

      // FIRST: Detect intent with current booking step context
      const intentResult = await this.aiService.detectIntent(
        messageContent,
        currentBookingStep
      );
      this.logger.debug(
        `Detected intent: ${intentResult.intent} with confidence: ${intentResult.confidence}`,
        {
          currentBookingStep,
          confidence: intentResult.confidence
        }
      );

      // If user is already in booking flow OR intent is booking-related with sufficient confidence
      if (
        currentBookingStep ||
        (intentResult.intent === 'start_booking' &&
          intentResult.confidence >= 0.6)
      ) {
        this.logger.debug('Handling as booking request', {
          currentBookingStep,
          intent: intentResult.intent,
          confidence: intentResult.confidence
        });

        // Use booking service for booking-related messages
        const bookingResult = await this.bookingService.handleBooking(
          contactId,
          conversationId,
          messageContent,
          existingSession?.id
        );

        aiResponse = bookingResult;
        shouldHandleBooking = true;

        this.logger.debug('Booking service response', {
          action: bookingResult.action,
          confidence: bookingResult.decision.confidence,
          step: bookingResult.decision.bookingDetails?.step
        });
      } else {
        // Use general AI for non-booking queries
        aiResponse = await this.aiService.decideReply(
          messageContent,
          enhancedContext,
          currentBookingStep
        );
        this.logger.debug('General AI response', {
          action: aiResponse.action,
          confidence: aiResponse.decision.confidence
        });
      }

      // Process the response
      if (aiResponse.action === 'ai' && aiResponse.decision.answer) {
        this.logger.log(
          `AI decided to reply with confidence: ${aiResponse.decision.confidence}, booking flow: ${shouldHandleBooking}`
        );

        const systemUserId = aiConfig.systemUserId;
        let replyResult;

        // Handle interactive or text response
        try {
          if (aiResponse.decision.interactiveList) {
            const whatsappInteractive = this.convertToWhatsAppInteractive(
              aiResponse.decision.interactiveList
            );
            if (!whatsappInteractive) {
              throw new Error(
                'Failed to convert interactive list to WhatsApp format'
              );
            }
            replyResult = await this.messageService.sendInteractiveMessage({
              contactId,
              interactiveData: whatsappInteractive
            });
          } else {
            // FIX: Corrected method name from SentTextMessage to sendTextMessage
            replyResult = await this.messageService.SentTextMessage(
              contactId,
              aiResponse.decision.answer,
              conversationId,
              systemUserId
            );
          }
        } catch (error) {
          this.logger.error('Failed to send message:', { error });

          // Send specific fallback message
          const fallbackMessage = aiResponse.decision.interactiveList
            ? "Sorry, we couldn't process your selection. Please try again or call +971 4 388 7688."
            : "Sorry, we couldn't process your request. Please call +971 4 388 7688 for assistance.";

          try {
            replyResult = await this.messageService.SentTextMessage(
              contactId,
              fallbackMessage,
              conversationId,
              systemUserId
            );
          } catch (fallbackError) {
            this.logger.error('Failed to send fallback message:', {
              fallbackError
            });
          }
          throw error;
        }

        // Handle booking completion (only for booking flow)
        if (
          shouldHandleBooking &&
          aiResponse.decision.bookingDetails?.bookingComplete
        ) {
          await this.handleBookingCompletion(
            contactId,
            conversationId,
            aiResponse.decision.bookingDetails,
            contact,
            systemUserId
          );
        }

        // Emit AI reply event
        this.eventEmitter.emit(`webhook.ai-reply.${conversationId}.sent`, {
          originalMessage: messageContent,
          aiReply: aiResponse.decision.answer,
          confidence: aiResponse.decision.confidence,
          reason: aiResponse.decision.reason,
          replyMessageId: replyResult.messageId,
          contactId,
          conversationId,
          isBookingFlow: shouldHandleBooking,
          bookingStep: aiResponse.decision.bookingDetails?.step
        });
      } else {
        this.eventEmitter.emit(`webhook.ai-reply.${conversationId}.skipped`, {
          originalMessage: messageContent,
          confidence: aiResponse.decision.confidence,
          reason: aiResponse.decision.reason,
          contactId,
          conversationId,
          isBookingFlow: shouldHandleBooking
        });
      }
    } catch (error) {
      this.logger.error(`Error in AI auto-reply processing:`, { error });

      // Fallback response to user
      try {
        const systemUserId = this.configService.get(
          'app.aiAutoReply.systemUserId'
        );
        await this.messageService.SentTextMessage(
          contactId,
          "Sorry, we couldn't process your request. Please call +971 4 388 7688 for assistance.",
          conversationId,
          systemUserId
        );
      } catch (fallbackError) {
        this.logger.error('Failed to send fallback message:', {
          fallbackError
        });
      }

      this.eventEmitter.emit(`webhook.ai-reply.${conversationId}.error`, {
        originalMessage: messageContent,
        error: error.message,
        contactId,
        conversationId
      });
    }
  }

  private async handleBookingCompletion(
    contactId: string,
    conversationId: string,
    bookingDetails: any,
    contact: any,
    systemUserId: string
  ) {
    try {
      this.logger.log(
        'Booking completion detected. Updating Contact table and creating Omnisell lead...'
      );

      const b = bookingDetails;

      // Validate required booking fields
      if (
        !b.time ||
        !b.date ||
        !b.service ||
        !b.petName ||
        !b.species ||
        !b.gender
      ) {
        this.logger.warn('Incomplete booking details', { bookingDetails: b });

        const missingFields: string[] = [];
        if (!b.petName) missingFields.push('pet name');
        if (!b.species) missingFields.push('species (dog/cat)');
        if (!b.gender) missingFields.push('gender');
        if (!b.service) missingFields.push('service');
        if (!b.date) missingFields.push('date');
        if (!b.time) missingFields.push('time');

        await this.messageService.SentTextMessage(
          contactId,
          `Please provide the missing details: ${missingFields.join(', ')}.`,
          conversationId,
          systemUserId
        );
        return;
      }

      // Generate booking summary with properly formatted time
      const formattedTime = this.formatTimeForDisplay(b.time);
      const bookingSummary =
        `${b.ownerName || contact?.name || 'A client'} booked an appointment ` +
        `for their ${b.gender} ${b.species} ${b.petName} ` +
        `for ${b.service} ` +
        `on ${b.date} ` +
        `at ${formattedTime}` +
        (b.consultant ? ` with ${b.consultant}` : '').trim();

      // Update Contact table with the latest booking details
      await this.prisma.contact.update({
        where: { id: contactId },
        data: {
          lastBookingDetailsJson: b,
          lastBookingSummary: bookingSummary.slice(0, 500)
        }
      });

      this.logger.debug('Updated Contact table with booking details', {
        contactId,
        bookingSummary,
        bookingDetails: b
      });

      // Create Omnisell lead
      const note = bookingSummary;
      const leadRes = await this.createOmnisellLead(
        contact?.name || 'WhatsApp User',
        contact?.phoneNumber || '',
        note
      );

      const bookingRes = await this.handleCreateBooking(
        contact?.name || 'WhatsApp User',
        b.petName,
        contact?.phoneNumber || '',
        note,
        b.date,
        b.time,
        leadRes.data.id || leadRes.id,
        b.gender
      );

      // Save the appointment ID to the booking session if we have a session ID
      if (b.id) {
        try {
          await this.prisma.bookingSession.update({
            where: { id: b.id },
            data: {
              appointmentId: bookingRes.id || bookingRes.appointmentId,
              status: 'confirmed'
            }
          });
          this.logger.debug('Updated booking session with appointment ID', {
            sessionId: b.id,
            appointmentId: bookingRes.id || bookingRes.appointmentId
          });
        } catch (error) {
          this.logger.error('Failed to update booking session with appointment ID', {
            error: error.message,
            sessionId: b.id
          });
        }
      }
    } catch (e: any) {
      this.logger.error(
        'Failed to process booking completion or create Omnisell lead:',
        {
          error: e?.response?.data || e?.message || e
        }
      );
      throw e; // Re-throw to be handled by main catch block
    }
  }

  private async handleCreateBooking(
    name: string,
    pet_name: string,
    phoneNumber: string,
    note: string,
    date: any,
    time: any,
    leadId?: string,
    pet_gender?: string,
    species?: string
  ) {
    try {
      species = species?.toLocaleLowerCase();
      const petTypeId =
        species === 'Dog'
          ? 'ce0ca1bc-29d1-4dda-a107-b87d5586b90d'
          : '94896281-f81d-47d3-b94b-01cbbda53dc0';
      const url =
        'https://console.omnisellcrm.com/api/bookings?org_api_token=a458b89befb9f0476b9f82453b1999fc29e6eff5c70364c158b3469b68e2504a';
      const payload = {
        entity_type: 'PET_CLINIC',
        booked_by_name: name,
        booked_by_phone: phoneNumber,
        booking_date: date,
        booking_time: time,
        requirements: note + 'Source: Whatsapp',
        lead_id: leadId || null,
        pet_gender: pet_gender || null,
        pet_name,
        entity_name: pet_name,
        create_pet_if_not_exists: true,
        pet_type_id: petTypeId
      };
      //  this.logger.debug("Payload:", payload)
      const res = await axios.post(url, payload, { timeout: 5000 });
      this.logger.log(`Created booking for ${phoneNumber}: ${res.status}`);
      return res.data;
    } catch (error) {
      this.logger.error(
        'Omnisell booking creation error:',
        error?.response?.data || error?.message || error
      );
      throw error;
    }
  }
  private async createOmnisellLead(
    name: string,
    phoneNumber: string,
    note: string
  ) {
    try {
      const url =
        'https://console.omnisellcrm.com/api/bookings/create-appointment';
      const payload = {
        name,
        orgid: 'TA-4EB1S',
        branchid: '6f3e49e7-6ae9-4cc2-a334-df90b09505ca',
        phone_number: phoneNumber,
        source_name: 'Whatsapp',
        note
      } as any;

      const headers: Record<string, string> = {
        'Content-Type': 'application/json'
      };

      const res = await axios.post(url, payload, { headers, timeout: 5000 });
      this.logger.log(
        `Created Omnisell lead for ${phoneNumber}: ${res.status}`
      );
      return res.data;
    } catch (error: any) {
      this.logger.error(
        'Omnisell lead creation error:',
        error?.response?.data || error?.message || error
      );
      throw error;
    }
  }

  private convertToWhatsAppInteractive(interactiveList: any): any {
    try {
      // Check if this should be buttons or list format
      if (
        interactiveList.interactiveType === 'button' &&
        interactiveList.buttons
      ) {
        // Use interactive buttons format for Meta/WhatsApp
        const whatsappFormat: any = {
          type: 'button',
          body: {
            text: interactiveList.bodyText || 'Please select an option:'
          },
          action: {
            buttons: interactiveList.buttons.map((button: any) => ({
              type: 'reply',
              reply: {
                id: button.reply.id,
                title:
                  button.reply.title.length > 20
                    ? button.reply.title.substring(0, 17) + '...'
                    : button.reply.title
              }
            }))
          }
        };

        // Add optional header if provided
        if (interactiveList.headerText) {
          whatsappFormat.header = {
            type: 'text',
            text: interactiveList.headerText
          };
        }

        // Add optional footer if provided
        if (interactiveList.footerText) {
          whatsappFormat.footer = {
            text: interactiveList.footerText
          };
        }

        this.logger.debug(
          'Converted AI interactiveList to WhatsApp button format:',
          JSON.stringify(whatsappFormat)
        );
        return whatsappFormat;
      } else {
        // Use list format (existing functionality)
        const whatsappFormat: any = {
          type: 'list',
          body: {
            text: interactiveList.bodyText || 'Please select an option:'
          },
          action: {
            button: interactiveList.buttonText || 'Select',
            sections:
              interactiveList.sections?.map((section: any) => ({
                title: section.title,
                rows: section.rows?.map((row: any) => {
                  // Truncate title to 24 characters max to comply with WhatsApp API limit
                  let title = row.title;
                  if (title.length > 24) {
                    title = title.substring(0, 21) + '...';
                  }

                  const rowObj: any = {
                    id: row.id,
                    title: title
                  };

                  // Add description if provided and within limits
                  if (row.description) {
                    // WhatsApp has a 72 character limit for descriptions
                    let description = row.description;
                    if (description.length > 72) {
                      description = description.substring(0, 69) + '...';
                    }
                    rowObj.description = description;
                  }

                  return rowObj;
                })
              })) || []
          }
        };

        // Add optional header if provided
        if (interactiveList.headerText) {
          whatsappFormat.header = {
            type: 'text',
            text: interactiveList.headerText
          };
        }

        // Add optional footer if provided
        if (interactiveList.footerText) {
          whatsappFormat.footer = {
            text: interactiveList.footerText
          };
        }

        this.logger.debug(
          'Converted AI interactiveList to WhatsApp list format:',
          JSON.stringify(whatsappFormat)
        );
        return whatsappFormat;
      }
    } catch (error) {
      this.logger.error(
        'Failed to convert interactiveList to WhatsApp format:',
        error
      );
      // Return a simple fallback format
      return {
        type: 'list',
        body: { text: 'Please select an option:' },
        action: {
          button: 'Select',
          sections: [
            {
              title: 'Options',
              rows: [{ id: 'fallback', title: 'Contact support' }]
            }
          ]
        }
      };
    }
  }

  private formatTimeForDisplay(timeStr: string): string {
    try {
      // If already in 12-hour format with AM/PM, return as is
      if (
        timeStr.toLowerCase().includes('am') ||
        timeStr.toLowerCase().includes('pm')
      ) {
        return timeStr;
      }

      // Convert 24-hour format to 12-hour format
      const [hours, minutes] = timeStr.split(':').map(Number);
      if (isNaN(hours) || isNaN(minutes)) {
        return timeStr; // Return original if invalid format
      }

      const period = hours >= 12 ? 'PM' : 'AM';
      const displayHours = hours % 12 || 12;
      return `${displayHours}:${minutes.toString().padStart(2, '0')} ${period}`;
    } catch (error) {
      this.logger.warn('Error formatting time for display', {
        timeStr,
        error: error.message
      });
      return timeStr; // Fallback to original string
    }
  }
}
