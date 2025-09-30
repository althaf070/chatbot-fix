
import { Controller, Get, Post, Query, Body, Logger, Res, Header, Param, Patch } from '@nestjs/common';
import { WebhookService } from './webhook.service';
import { Public } from 'src/common/decoraters/public.decorater';
import { Response } from 'express';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';

@Public()
@ApiTags('webhook')
@Controller('webhook')
export class WebhookController {
  private readonly logger = new Logger(WebhookController.name);

  constructor(private readonly webhookService: WebhookService) {}

  @Get()
  @Header('Content-Type', 'text/plain')
  // @SkipInterceptor()
  verifyWebhook(@Query() query: any, @Res() res: Response) {
    const VERIFY_TOKEN = process.env.WHATSAPP_VERIFY_TOKEN;

    this.logger.log('Webhook verification request received');
    this.logger.debug({
      expectedToken: VERIFY_TOKEN,
      receivedToken: query['hub.verify_token'],
    });

    if (
      query['hub.mode'] === 'subscribe' &&
      query['hub.verify_token'] === VERIFY_TOKEN
    ) {
      this.logger.log('Webhook verification successful');
      return res.status(200).send(String(query['hub.challenge']));
    }

    this.logger.warn('Webhook verification failed - invalid token');
    return res.status(403).send('Invalid verify token');
  }
  
  @Post()
  @ApiOperation({ summary: 'Handle WhatsApp webhook' })
  @ApiResponse({ status: 200, description: 'Webhook processed successfully' })
  async handleWebhook(@Body() payload: any) {
    try {
      this.logger.log('Webhook POST request received');
      
      // Validate webhook payload
      if (!payload || !payload.entry) {
        this.logger.warn('Invalid webhook payload received');
        return { status: 'error', message: 'Invalid payload' };
      }

      // Process the webhook
      await this.webhookService.processWebhook(payload);
      
      this.logger.log('Webhook processed successfully');
      return { status: 'success' };
      
    } catch (error) {
      this.logger.error('Error processing webhook:', error);
      return { status: 'error', message: error.message };
    }
  }


  @Patch('mark-read/:conversationId')
  async markRead(@Param('conversationId') conversationId: string) {
    try {
      if (!conversationId) {
        this.logger.warn('No conversationId provided for mark-read endpoint');
        throw new Error('Conversation ID is required');
      }

      this.logger.log(`Marking messages as read for conversation ${conversationId}`);
      await this.webhookService.markMessagesAsRead(conversationId);
      
      return { message: `Messages marked as read for conversation ${conversationId}` };
    } catch (error) {
      this.logger.error(`Error marking messages as read for conversation ${conversationId}: ${error.message}`);
      throw error;
    }
  }
  
}
