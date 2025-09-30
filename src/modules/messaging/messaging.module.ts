import { Module, forwardRef } from '@nestjs/common';
import { MessageService } from './messaging.service';
import { HttpModule } from '@nestjs/axios';
import { MessagingController } from './messaging.controller';
import { FileUploadService } from '../file-upload/file-upload.service';
import { WebhookModule } from '../webhook/webhook.module';
import { ApitokenModule } from '../settings/apitoken/apitoken.module';
import { ApiTokenGuard } from 'src/guards/apitoken.gaurd';

@Module({
  providers: [MessageService, FileUploadService, ApiTokenGuard],
  controllers: [MessagingController],
  imports: [
    HttpModule.register({
      timeout: 5000,
      maxRedirects: 5,
    }),
    forwardRef(() => WebhookModule),
    ApitokenModule,
  ],
  exports: [MessageService],
})
export class MessagingModule {}