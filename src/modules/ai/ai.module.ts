import { Module } from '@nestjs/common';
import { AiService } from './ai.service';
import { SlotService } from './slot.service';
import { HttpModule } from '@nestjs/axios';
import { BookingService } from './booking.service';

@Module({
  imports: [HttpModule],
  providers: [AiService, SlotService,BookingService],
  exports: [AiService, SlotService,BookingService]
})
export class AiModule {}
