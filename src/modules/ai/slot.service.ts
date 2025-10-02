import { Injectable, Logger, HttpException, HttpStatus } from '@nestjs/common';
import { HttpService } from '@nestjs/axios';
import { ConfigService } from '@nestjs/config';
import { firstValueFrom, catchError, timeout, retry } from 'rxjs';
import { DateUtil } from '../../util/date.util';

export interface ConsultantSlot {
  id: string;
  start_time: string;
  isActive: boolean;
}

export interface Consultant {
  id: string;
  name: string;
  consultant_slots: ConsultantSlot[];
}

export interface SlotApiResponse {
  success: boolean;
  message: string;
  data: Consultant[];
}

export interface SlotAvailability {
  date: string;
  consultantSlots: Array<{
    consultant: string;
    consultantId: string;
    times: string[];
  }>;
}

@Injectable()
export class SlotService {
  private readonly logger = new Logger(SlotService.name);

  constructor(
    private readonly configService: ConfigService,
    private readonly httpService: HttpService,
  ) {}

  /** Fetch slots for the next n working days */
  async getNextDaysSlots(days: number = 5): Promise<SlotAvailability[]> {
    const today = new Date();
    const workingDays: Date[] = [];
    let cursor = new Date(today);
    cursor.setDate(today.getDate() + 1);

    while (workingDays.length < days) {
      if (DateUtil.isWorkingDay(cursor) && DateUtil.isFutureDate(cursor)) {
        workingDays.push(new Date(cursor));
      }
      cursor.setDate(cursor.getDate() + 1);
    }

    const slots: SlotAvailability[] = [];
    for (const day of workingDays) {
      const daySlots = await this.fetchSlotsForDate(day);
      if (daySlots) slots.push(daySlots);
    }

    return slots;
  }

  /** Fetch slots for a specific date */
  async fetchSlotsForDate(date: Date): Promise<SlotAvailability | null> {
    const dateStr = DateUtil.formatDate(date);
    const url = this.buildApiUrl(dateStr);

    try {
      const response = await firstValueFrom(
        this.httpService.get<SlotApiResponse>(url).pipe(
          timeout(10000),
          retry({ count: 2, delay: 500 }),
          catchError((error) => {
            this.logger.error(`API request failed for ${dateStr}: ${error.message}`);
            throw new HttpException(
              `Failed to fetch slots for ${dateStr}`,
              error.response?.status || HttpStatus.INTERNAL_SERVER_ERROR,
            );
          }),
        ),
      );

      return this.processApiResponse(response.data, dateStr);
    } catch (error) {
      this.logger.error(`Failed to fetch slots for ${dateStr}: ${error.message}`);
      return null;
    }
  }

  /** Process API response into SlotAvailability */
  private processApiResponse(response: SlotApiResponse, dateStr: string): SlotAvailability | null {
    if (!response.success || !Array.isArray(response.data)) {
      return { date: dateStr, consultantSlots: [] };
    }

    const consultantSlots = response.data.map((consultant) => {
      const times = consultant.consultant_slots
        .filter((s) => s.isActive)
        .map((s) => {
          // Ensure the time is in HH:MM format
          if (s.start_time.includes(':') && s.start_time.split(':').length >= 2) {
            const [hours, minutes] = s.start_time.split(':');
            return `${hours}:${minutes}`;
          }
          return s.start_time;
        })
        .sort();
      return {
        consultant: consultant.name,
        consultantId: consultant.id,
        times,
      };
    }).filter((c) => c.times.length > 0);

    return { date: dateStr, consultantSlots };
  }

  /** Build API URL for a given date */
  private buildApiUrl(date: string): string {
    const baseUrl = this.configService.get<string>('app.omnisellURL');
    const apiToken = this.configService.get<string>('app.omnisellApiToken');

    if (!baseUrl || !apiToken) {
      throw new HttpException('Missing Omnisell configuration', HttpStatus.INTERNAL_SERVER_ERROR);
    }

    return `${baseUrl}/api/listing/consultants?org_api_token=${apiToken}&date=${date}`;
  }
}
