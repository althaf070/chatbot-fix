import {
  Controller,
  Post,
  Param,
  Body,
  UploadedFile,
  UseInterceptors,
  Get,
  UseGuards
} from '@nestjs/common';
import { ApiOperation, ApiParam, ApiResponse } from '@nestjs/swagger';
import { MessageService } from './messaging.service';
import { CurrentUser } from 'src/common/decoraters/current-user.decorater';
import { FileInterceptor } from '@nestjs/platform-express';
import { Public } from 'src/common/decoraters/public.decorater';
import { ApiTokenGuard } from 'src/guards/apitoken.gaurd';

@Controller('messaging')
export class MessagingController {
  constructor(private readonly messagingService: MessageService) {}

  @Post('send-bulk/:campaignId')
  @ApiOperation({ summary: 'Send bulk WhatsApp messages for a campaign' })
  @ApiResponse({ status: 200, description: 'Messages sent successfully' })
  @ApiResponse({
    status: 404,
    description: 'Campaign not found or has no recipients'
  })
  async sendBulk(
    @Param('campaignId') campaignId: string,
    @CurrentUser('id') userId: string
  ) {
    return this.messagingService.sendBulkMessages(campaignId, userId);
  }
  @Post('text')
  @ApiOperation({
    summary: 'Send a text WhatsApp message to a contact in a conversation'
  })
  @ApiResponse({ status: 200, description: 'Text message sent successfully' })
  @ApiResponse({ status: 400, description: 'Missing or invalid parameters' })
  @ApiResponse({
    status: 404,
    description: 'Contact or conversation not found'
  })
  async sendTextMessage(
    @Body('contactId') contactId: string,
    @Body('conversationId') conversationId: string,
    @Body('content') content: string,
    @CurrentUser('id') userId: string
  ) {
    return this.messagingService.SentTextMessage(
      contactId,
      content,
      conversationId,
      userId
    );
  }

  @Post('media')
  @UseInterceptors(FileInterceptor('file'))
  @ApiOperation({
    summary: 'Send a media WhatsApp message to a contact in a conversation'
  })
  @ApiResponse({ status: 200, description: 'Media message sent successfully' })
  @ApiResponse({ status: 400, description: 'Missing or invalid parameters' })
  @ApiResponse({
    status: 404,
    description: 'Contact or conversation not found'
  })
  async sendMediaMessage(
    @Body('contactId') contactId: string,
    @Body('conversationId') conversationId: string,
    @Body('mediaType') mediaType: string,
    @CurrentUser('id') userId: string,
    @UploadedFile() file: Express.Multer.File
  ) {
    return this.messagingService.sendMediaMessage(
      contactId,
      file,
      mediaType as 'image' | 'video' | 'document' | 'audio',
      conversationId,
      userId
    );
  }
  @Post('template')
  @ApiOperation({
    summary: 'Send a WhatsApp template message to a contact in a conversation'
  })
  @ApiResponse({
    status: 200,
    description: 'Template message sent successfully'
  })
  @ApiResponse({ status: 400, description: 'Missing or invalid parameters' })
  @ApiResponse({
    status: 404,
    description: 'Contact, conversation, or template not found'
  })
  @Post('template')
  async sendTemplateMessage(
    @Body('contactID') contactId: string,
    @Body('templateName') templateName: string,
    // @Body('conversationId') conversationId: string,
    @CurrentUser('id') userId: string
  ) {
    return this.messagingService.sendSingleTemplateMessage({
      contactId,
      templateName,
      userId
    });
  }
  @Get(':messageId')
  @ApiOperation({ summary: 'Get a message by ID' })
  @ApiResponse({ status: 200, description: 'Message retrieved successfully' })
  @ApiParam({ name: 'messageId', required: true })
  @ApiResponse({ status: 404, description: 'Message not found' })
  async getmessages(@Param('messageId') messageId: string) {
    return this.messagingService.findMessageById(messageId);
  }
  @Public() 
  @UseGuards(ApiTokenGuard)
  @Post('alerts')
  @ApiOperation({ summary: 'Send an alert message' })
  @ApiResponse({ status: 200, description: 'Alert message sent successfully' })
  @ApiResponse({ status: 400, description: 'Invalid request body' })
  @ApiResponse({ status: 401, description: 'Unauthorized' })
  async sendAlert(
    @Body('templateName') templateName: string,
    @Body('phoneNumber') phoneNumber: string,
    @Body('name') name: string
  ) {
    return this.messagingService.sendWhatsappAlert(templateName, phoneNumber, name);
  }

}
