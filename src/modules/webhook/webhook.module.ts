import { SettingsModule } from './../settings/settings.module';
import { Module, forwardRef } from '@nestjs/common';
import { WebhookService } from './webhook.service';
import { WebhookController } from './webhook.controller';
import { WebhookGateway } from './webhook.gateway';
import { WebhookUtility } from './utility.webhook';
import { AiModule } from '../ai/ai.module';
import { MessagingModule } from '../messaging/messaging.module';
import { HttpModule } from '@nestjs/axios';

@Module({
  imports: [AiModule,SettingsModule,HttpModule, forwardRef(() => MessagingModule)],
  controllers: [WebhookController],
  providers: [WebhookService,WebhookGateway,WebhookUtility],
  exports: [WebhookService]
})
export class WebhookModule {}
