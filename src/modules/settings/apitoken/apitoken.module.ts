import { Module } from '@nestjs/common';
import { ApiTokenService } from './apitoken.service';
import { ApitokenController } from './apitoken.controller';

@Module({
  controllers: [ApitokenController],
  providers: [ApiTokenService],
  exports: [ApiTokenService],
})
export class ApitokenModule {}