import { Injectable, Logger } from '@nestjs/common';
import { CreateSettingDto } from './dto/create-setting.dto';
import { UpdateSettingDto } from './dto/update-setting.dto';
import { PrismaService } from 'src/prisma/prisma.service';
import * as moment from 'moment-timezone';

import { CreateWorkingHourDto, UpdateWorkingHourDto } from './dto/create-working-hour.dto';
import { CreateHolidayDto, UpdateHolidayDto } from './dto/create-holiday.dto';

@Injectable()
export class SettingsService {
    private readonly logger = new Logger(SettingsService.name);
  constructor(private readonly prisma: PrismaService) {}
async createConfig(createSettingDto: CreateSettingDto) {
  const existingConfig = await this.prisma.config.findFirst();
  if (existingConfig) {
    throw new Error('A configuration already exists. Update the existing one instead.');
  }
  return this.prisma.config.create({
    data: {
      defaultMode: createSettingDto.defaultMode || 'AUTO_REPLY',
  
      timezone: createSettingDto.timezone || 'Asia/Dubai',
    },
  });
}

async canBotReply(): Promise<boolean> {
  try {
    const botSetting = await this.prisma.config.findFirst({
      take: 1
    });
    
    if (!botSetting) {
      this.logger.warn('No active bot settings found');
      return true; // No settings = allow replies by default
    }

    // console.log("✅ Bot settings:", botSetting);

    // 1. Check if AI is manually turned off
    if (botSetting.aiEnabled === false) {
      this.logger.debug('AI is manually disabled');
      return false;
    }

    const timezone = botSetting.timezone || 'Asia/Dubai';
    const now = moment().tz(timezone);
    const today = now.clone().startOf('day');

    console.log(`🕒 Current time in ${timezone}:`, now.format());
    console.log(`📅 Today:`, today.format('YYYY-MM-DD'));

    // 2. Check if today is a holiday
    const holidays = await this.prisma.holiday.findMany({
      where: { 
        configId: botSetting.id, 
        isActive: true 
      }
    });

    console.log(`🎄 Holidays found:`, holidays.length);

    const isHoliday = holidays.some((holiday) => {
      const holidayDate = moment(holiday.holidayDate).tz(timezone).startOf('day');
      
      if (holiday.isRecurring) {
        return holidayDate.month() === today.month() && 
               holidayDate.date() === today.date();
      } else {
        return holidayDate.isSame(today, 'day');
      }
    });

    if (isHoliday) {
      this.logger.debug('Today is a holiday, AI replies enabled');
      return true;
    }

    // 3. Check working hours
    const dayOfWeek = now.day();
    console.log(`📅 Day of week: ${dayOfWeek}`);

    const workingHours = await this.prisma.workingHour.findMany({
      where: { 
        configId: botSetting.id, 
        dayOfWeek, 
        isActive: true 
      }
    });

    console.log(`🕐 Working hours for today:`, workingHours);

    if (workingHours.length === 0) {
      // No working hours configured for today = treat as 24/7 working day
      // So AI should NOT reply (business is considered open)
      this.logger.debug(`No working hours configured for day ${dayOfWeek}, business considered open`);
      return false;
    }

    // 4. Check if current time is within working hours
    const currentTime = now.format('HH:mm');
    const isWithinWorkingHours = workingHours.some(wh => 
      currentTime >= wh.startTime && currentTime <= wh.endTime
    );

    console.log(`⏰ Current time: ${currentTime}, Within working hours: ${isWithinWorkingHours}`);

    const shouldAIReply = !isWithinWorkingHours;
    
    console.log(`✅ Final result: ${shouldAIReply ? 'AI CAN reply' : 'AI CANNOT reply (human hours)'}`);

    return shouldAIReply;

  } catch (error) {
    this.logger.error('Error in canBotReply:', error);
    return false; // Fail safe - don't reply if we can't determine status
  }
}

  async updateConfig(id: string, updateSettingDto: UpdateSettingDto) {
  return this.prisma.config.update({
    where: { id },
    data: {
      defaultMode: updateSettingDto.defaultMode,
      timezone: updateSettingDto.timezone,
      aiEnabled: updateSettingDto.aiEnabled,
      updatedAt: new Date(),
    },
  });
}
async getConfig(includeRelations: boolean = false) {
  return this.prisma.config.findFirst({
    include: includeRelations ? { WorkingHour: true, Holiday: true } : undefined,
  });
}
async createWorkingHour(createWorkingHourDto: CreateWorkingHourDto) {
  const config = await this.prisma.config.findFirst();
  if (!config) throw new Error('No configuration exists. Create one first.');
  return this.prisma.workingHour.create({
    data: {
      configId: config.id,
      dayOfWeek: createWorkingHourDto.dayOfWeek,
      startTime: createWorkingHourDto.startTime,
      endTime: createWorkingHourDto.endTime,
      isActive: createWorkingHourDto.isActive ?? true,
    },
  });
}
async updateWorkingHour(id: string, updateWorkingHourDto: UpdateWorkingHourDto) {
  return this.prisma.workingHour.update({
    where: { id },
    data: {
      dayOfWeek: updateWorkingHourDto.dayOfWeek,
      startTime: updateWorkingHourDto.startTime,
      endTime: updateWorkingHourDto.endTime,
      isActive: updateWorkingHourDto.isActive,
    },
  });
}
async createHoliday( createHolidayDto: CreateHolidayDto) {
   const config = await this.prisma.config.findFirst();
  if (!config) throw new Error('No configuration exists. Create one first.');
    return this.prisma.holiday.create({
      data: {
        configId:config.id,
        holidayDate: createHolidayDto.holidayDate,
        isRecurring: createHolidayDto.isRecurring ?? false,
        name: createHolidayDto.name,
        isActive: createHolidayDto.isActive ?? true,
      },
    });
  }
  async updateHoliday(id: string, updateHolidayDto: UpdateHolidayDto) {
    return this.prisma.holiday.update({
      where: { id },
      data: {
        holidayDate: updateHolidayDto.holidayDate
          ? new Date(updateHolidayDto.holidayDate)
          : undefined,
        name: updateHolidayDto.name,
        isRecurring: updateHolidayDto.isRecurring,
        isActive: updateHolidayDto.isActive,
      },
    });
  }
  async deleteHoliday(id: string) {
  return this.prisma.holiday.delete({
    where: { id },
  });
}

  async getWorkingHours() {
    const config = await this.prisma.config.findFirst();
    if (!config) throw new Error('No configuration exists.');
    return this.prisma.workingHour.findMany({
      where: { configId: config.id },
      orderBy: { dayOfWeek: 'asc' },
    });
  }

  async getHolidays() {
    const config = await this.prisma.config.findFirst();
    if (!config) throw new Error('No configuration exists.');
    return this.prisma.holiday.findMany({
      where: { configId: config.id },
      orderBy: { holidayDate: 'asc' },
    });
  }

  async getWorkingHourById(id: string) {
    return this.prisma.workingHour.findUnique({
      where: { id },
    });
  }

  async getHolidayById(id: string) {
    return this.prisma.holiday.findUnique({
      where: { id },
    });
  }

  async deleteWorkingHour(id: string) {
    return this.prisma.workingHour.delete({
      where: { id },
    });
  }
}


