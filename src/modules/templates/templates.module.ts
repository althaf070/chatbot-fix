import { Module } from '@nestjs/common';
import { TemplatesController } from './templates.controller';
import { HttpModule } from '@nestjs/axios';
import { FileUploadModule } from '../file-upload/file-upload.module';
import { TemplateService } from './templates.service';

@Module({
  controllers: [TemplatesController],
  imports: [
    HttpModule,
    FileUploadModule
  ],
  providers: [TemplateService],
})
export class TemplatesModule {}
