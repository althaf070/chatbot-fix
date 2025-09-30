import { Module } from '@nestjs/common';
import { SettingsService } from './settings.service';
import { SettingsController } from './settings.controller';
import { ApitokenModule } from './apitoken/apitoken.module';


@Module({
  controllers: [SettingsController],
  providers: [SettingsService],
  imports: [ApitokenModule],
  exports: [SettingsService],
})
export class SettingsModule {}
