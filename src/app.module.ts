import { Module } from '@nestjs/common';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { ContactsModule } from './modules/contacts/contacts.module';
import { PrismaModule } from './prisma/prisma.module';
import { ConfigModule } from '@nestjs/config';
import { TemplatesModule } from './modules/templates/templates.module';
import { CampaignModule } from './modules/campaign/campaign.module';
import { AuthModule } from './modules/auth/auth.module';
import { MessagingModule } from './modules/messaging/messaging.module';
import { ConversationModule } from './modules/conversation/conversation.module';
import { EventEmitterModule } from '@nestjs/event-emitter';
import { WebhookModule } from './modules/webhook/webhook.module';
import metaConfig from './configs/meta.config';
import authConfig from './configs/auth.config';

import { APP_GUARD } from '@nestjs/core';
import { AuthGuard } from './guards/authenticated.guard';
import { FileUploadModule } from './modules/file-upload/file-upload.module';
import { LabelModule } from './modules/label/label.module';
import { AiModule } from './modules/ai/ai.module';
import { TasksModule } from './modules/tasks/tasks.module';
import { FollowupModule } from './modules/followup/followup.module';
import { NotesModule } from './modules/notes/notes.module';
import { LeadsModule } from './modules/leads/leads.module';
import appConfig from './configs/app.config';
import { ScheduleModule } from '@nestjs/schedule';
import { SettingsModule } from './modules/settings/settings.module';

@Module({
  imports: [
    ScheduleModule.forRoot(),
    ConfigModule.forRoot({
      isGlobal: true,
      load: [metaConfig, authConfig,appConfig],
      envFilePath: '.env',
    }),
    EventEmitterModule.forRoot({
      wildcard: true,
      delimiter: '.',
      ignoreErrors: false,
    }),
    ContactsModule,
    PrismaModule,
    TemplatesModule,
    CampaignModule,
    AuthModule,
    MessagingModule,
    ConversationModule,
   
    WebhookModule,
    ConfigModule,
    FileUploadModule,
    LabelModule,
    AiModule,
    TasksModule,
    FollowupModule,
    NotesModule,
    LeadsModule,
    SettingsModule,
  ],
  controllers: [AppController],
  providers: [
    AppService,
    {
      provide: APP_GUARD,
      useClass: AuthGuard,
    },
  ],
})
export class AppModule {}