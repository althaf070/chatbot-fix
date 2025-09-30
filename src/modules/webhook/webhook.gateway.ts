import {
  WebSocketGateway,
  WebSocketServer,
  OnGatewayConnection,
  OnGatewayDisconnect,
  SubscribeMessage
} from '@nestjs/websockets';
import { Server, Socket } from 'socket.io';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { Logger } from '@nestjs/common';

@WebSocketGateway({ namespace: '/webhook', cors: { origin: '*' } })
export class WebhookGateway
  implements OnGatewayConnection, OnGatewayDisconnect
{
  @WebSocketServer() server: Server;
  private readonly logger = new Logger(WebhookGateway.name);

  constructor(private eventEmitter: EventEmitter2) {
    this.setupEventListeners();
  }

  setupEventListeners() {
    this.eventEmitter.on(
      'webhook.message.*.new',
      (data: any, event: string) => {
        const conversationId = this.getConversationIdFromEvent(event);
        // Emit to conversation-specific room for chat screens
        this.sendStatusUpdateToRoom(
          `webhook-incoming-${conversationId}`,
          { ...data },
          'incoming'
        );

        // Emit global conversation update for listing screen
        this.server.to('webhook-conversations').emit('conversation.update', {
          conversationId: data.conversationId,
          lastMessage: data.content,
          lastMessageType: data.messageType,
          updatedAt: data.createdAt,
          contactId: data.contactId,
          phoneNumber: data.phoneNumber,
          contactName: data.contactName || ''
        });
        // this.logger.log(
        //   `Emitted conversation.update for conversation ${data.conversationId}`
        // );
      }
    );

    this.eventEmitter.on(
      'webhook.status.*.update',
      (data: any, event: string) => {
        const conversationId = this.getConversationIdFromEvent(event);
        this.sendStatusUpdateToRoom(
          `webhook-status-${conversationId || 'general'}`,
          { ...data },
          'status'
        );
      }
    );

    // Forward conversation last-message updates emitted by services
    this.eventEmitter.on(
      'webhook.conversation.*.update',
      (data: any, event: string) => {
        const conversationId = this.getConversationIdFromEvent(event);
        const enriched = {
          conversationId,
          lastMessage: data?.lastMessage,
          lastMessageType: data?.lastMessageType,
          updatedAt:
            data?.updatedAt && typeof data.updatedAt.toISOString === 'function'
              ? data.updatedAt.toISOString()
              : data?.updatedAt,
          contactId: data?.contactId ?? data?.contact?.id,
          phoneNumber: data?.contact?.phoneNumber,
          contactName: data?.contact?.name || ''
        };
        this.server.to('webhook-conversations').emit('conversation.update', enriched);
        // this.logger.log(
        //   `Forwarded conversation.update for conversation ${conversationId}`
        // );
      }
    );

    // Campaign-related events
    this.eventEmitter.on('campaign.*.start', (data: any, event: string) => {
      const campaignId = this.getCampaignIdFromEvent(event);
      this.sendCampaignStatusUpdate(`campaign-${campaignId}`, { ...data }, 'start');
    });

    this.eventEmitter.on('campaign.*.progress', (data: any, event: string) => {
      const campaignId = this.getCampaignIdFromEvent(event);
      this.sendCampaignProgressUpdate(`campaign-${campaignId}`, { ...data }, 'progress');
    });

    this.eventEmitter.on('campaign.*.error', (data: any, event: string) => {
      const campaignId = this.getCampaignIdFromEvent(event);
      this.sendCampaignStatusUpdate(`campaign-${campaignId}`, { ...data }, 'error');
    });

    this.eventEmitter.on('campaign.*.complete', (data: any, event: string) => {
      const campaignId = this.getCampaignIdFromEvent(event);
      this.sendCampaignStatusUpdate(`campaign-${campaignId}`, { ...data }, 'complete');
    });
  }

  private getConversationIdFromEvent(event: string): string {
    if (!event) return '';
    const parts = event.split('.');
    return parts.length > 2 ? parts[2] : '';
  }

  private getCampaignIdFromEvent(event: string): string {
    if (!event) return '';
    const parts = event.split('.');
    return parts.length > 1 ? parts[1] : '';
  }

  handleConnection(client: Socket) {
    this.logger.log(`Client ${client.id} connected to webhook updates`);
    // Automatically join the global conversations room
    client.join('webhook-conversations');
    this.logger.log(`Client ${client.id} joined room webhook-conversations`);
  }

  handleDisconnect(client: Socket) {
    this.logger.log(`Client ${client.id} disconnected from webhook updates`);
  }

  @SubscribeMessage('join')
  handleJoin(client: Socket, room: string) {
    if (
      room.startsWith('webhook-incoming-') ||
      room.startsWith('webhook-status-') ||
      room.startsWith('campaign-') ||
      room === 'webhook-conversations'
    ) {
      client.join(room);
      this.logger.log(`Client ${client.id} joined room ${room}`);
    }
  }

  @SubscribeMessage('leave')
  handleLeave(client: Socket, room: string) {
    if (
      room.startsWith('webhook-incoming-') ||
      room.startsWith('webhook-status-') ||
      room.startsWith('campaign-') ||
      room === 'webhook-conversations'
    ) {
      client.leave(room);
      this.logger.log(`Client ${client.id} left room ${room}`);
    }
  }

  sendStatusUpdateToRoom(room: string, data: any, eventType: string) {
    if (this.server) {
      const enrichedData = {
        ...data,
        ...(room.startsWith('webhook-incoming-')
          ? { conversationId: room.replace('webhook-incoming-', '') }
          : {}),
        ...(room.startsWith('webhook-status-')
          ? { conversationId: room.replace('webhook-status-', '') }
          : {})
      };
      this.server.to(room).emit(eventType, enrichedData);
      // this.logger.log(
      //   `Emitted ${eventType} to room ${room}:`,
      //   JSON.stringify(enrichedData, null, 2)
      // );
    } else {
      this.logger.warn(
        `WebSocket server not initialized, cannot emit to ${room}`
      );
    }
  }

  sendCampaignProgressUpdate(room: string, data: any, eventType: string) {
    if (this.server) {
      const enrichedData = {
        ...data,
        ...(room.startsWith('campaign-') ? { campaignId: room.replace('campaign-', '') } : {})
      };
      // this.logger.log(
      //   `Emitting campaign ${eventType} to room ${room} with data: ${JSON.stringify(enrichedData, null, 2)}`
      // );
      this.server.to(room).emit(eventType, enrichedData);
    } else {
      this.logger.warn(
        `WebSocket server not initialized, cannot emit campaign update to ${room}`
      );
    }
  }
  sendCampaignStatusUpdate(room: string, data: any, eventType: string) {
    if (this.server) {
      const enrichedData = {
        ...data,
        ...(room.startsWith('campaign-') ? { campaignId: room.replace('campaign-', '') } : {})
      };
      this.server.to(room).emit(eventType, enrichedData);
      // this.logger.log(
      //   `Emitted campaign status ${eventType} to room ${room}:`,
      //   JSON.stringify(enrichedData, null, 2)
      // );
    } else {
      this.logger.warn(
        `WebSocket server not initialized, cannot emit campaign status to ${room}`
      );
    }
  }

  sendRecipientUpdate(room: string, data: any, eventType: string) {
    if (this.server) {
      const enrichedData = {
        ...data,
        ...(room.startsWith('campaign-') ? { campaignId: room.replace('campaign-', '') } : {})
      };
      this.server.to(room).emit(eventType, enrichedData);
      // this.logger.log(
      //   `Emitted recipient update ${eventType} to room ${room}:`,
      //   JSON.stringify(enrichedData, null, 2)
      // );
    } else {
      this.logger.warn(
        `WebSocket server not initialized, cannot emit recipient update to ${room}`
      );
    }
  }

  sendRecipientStatusUpdate(room: string, data: any, eventType: string) {
    if (this.server) {
      const enrichedData = {
        ...data,
        ...(room.startsWith('campaign-') ? { campaignId: room.replace('campaign-', '') } : {})
      };
      this.server.to(room).emit(eventType, enrichedData);
      // this.logger.log(
      //   `Emitted recipient status ${eventType} to room ${room}:`,
      //   JSON.stringify(enrichedData, null, 2)
      // );
    } else {
      this.logger.warn(
        `WebSocket server not initialized, cannot emit recipient status to ${room}`
      );
    }
  }
  @SubscribeMessage('markAsRead')
  handleMarkAsRead(client: Socket, payload: { conversationId: string }) {
    const { conversationId } = payload;
    if (!conversationId) {
      this.logger.warn(
        `Invalid conversationId provided for markAsRead: ${conversationId}`
      );
      return;
    }
    this.logger.log(
      `Client ${client.id} requested to mark messages as read for conversation ${conversationId}`
    );
    this.eventEmitter.emit('webhook.message.read', { conversationId });
  }
}
