import {
  Controller,
  Get,
  Post,
  Body,
  Patch,
  Param,
  Delete,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import {
  ApiTags,
  ApiOperation,
  ApiResponse,
  ApiParam,
  ApiBody,
  ApiCreatedResponse,
  ApiOkResponse,
} from '@nestjs/swagger';
import { SettingsService } from './settings.service';
import { CreateSettingDto } from './dto/create-setting.dto';
import { UpdateSettingDto } from './dto/update-setting.dto';
import { CreateWorkingHourDto, UpdateWorkingHourDto } from './dto/create-working-hour.dto';
import { CreateHolidayDto, UpdateHolidayDto } from './dto/create-holiday.dto';
import { Public } from 'src/common/decoraters/public.decorater';

@ApiTags('Settings')
@Controller('settings')
export class SettingsController {
  constructor(private readonly settingsService: SettingsService) {}
@Public()
  @Post('config')
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Create configuration' })
  @ApiCreatedResponse({ description: 'Configuration created successfully' })
  @ApiBody({ type: CreateSettingDto })
  createConfig(@Body() createSettingDto: CreateSettingDto) {
    return this.settingsService.createConfig(createSettingDto);
  }

  @Patch('config/:id')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Update configuration' })
  @ApiParam({ name: 'id', description: 'Configuration ID' })
  @ApiOkResponse({ description: 'Configuration updated successfully' })
  @ApiBody({ type: UpdateSettingDto })
  updateConfig(
    @Param('id') id: string,
    @Body() updateSettingDto: UpdateSettingDto,
  ) {
    return this.settingsService.updateConfig(id, updateSettingDto);
  }

  @Get('config')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Get configuration' })
  @ApiOkResponse({ description: 'Configuration retrieved successfully' })
  getConfig() {
    return this.settingsService.getConfig();
  }



  @Post('working-hours')
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Create working hours' })
  @ApiCreatedResponse({ description: 'Working hours created successfully' })
  @ApiBody({ type: CreateWorkingHourDto })
  createWorkingHour(@Body() createWorkingHourDto: CreateWorkingHourDto) {
    return this.settingsService.createWorkingHour(createWorkingHourDto);
  }

  @Get('working-hours')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Get all working hours' })
  @ApiOkResponse({ description: 'Working hours retrieved successfully' })
  getWorkingHours() {
    return this.settingsService.getWorkingHours();
  }

  @Get('working-hours/:id')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Get working hour by ID' })
  @ApiParam({ name: 'id', description: 'Working hour ID' })
  @ApiOkResponse({ description: 'Working hour retrieved successfully' })
  getWorkingHourById(@Param('id') id: string) {
    return this.settingsService.getWorkingHourById(id);
  }

  @Patch('working-hours/:id')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Update working hours' })
  @ApiParam({ name: 'id', description: 'Working hour ID' })
  @ApiOkResponse({ description: 'Working hours updated successfully' })
  @ApiBody({ type: UpdateWorkingHourDto })
  updateWorkingHour(
    @Param('id') id: string,
    @Body() updateWorkingHourDto: UpdateWorkingHourDto,
  ) {
    return this.settingsService.updateWorkingHour(id, updateWorkingHourDto);
  }

  @Delete('working-hours/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Delete working hour' })
  @ApiParam({ name: 'id', description: 'Working hour ID' })
  @ApiResponse({ status: 204, description: 'Working hour deleted successfully' })
  deleteWorkingHour(@Param('id') id: string) {
    return this.settingsService.deleteWorkingHour(id);
  }

  @Post('holidays')
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Create holiday' })
  @ApiCreatedResponse({ description: 'Holiday created successfully' })
  @ApiBody({ type: CreateHolidayDto })
  createHoliday(@Body() createHolidayDto: CreateHolidayDto) {
    return this.settingsService.createHoliday(createHolidayDto);
  }

  @Get('holidays')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Get all holidays' })
  @ApiOkResponse({ description: 'Holidays retrieved successfully' })
  getHolidays() {
    return this.settingsService.getHolidays();
  }

  @Get('holidays/:id')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Get holiday by ID' })
  @ApiParam({ name: 'id', description: 'Holiday ID' })
  @ApiOkResponse({ description: 'Holiday retrieved successfully' })
  getHolidayById(@Param('id') id: string) {
    return this.settingsService.getHolidayById(id);
  }

  @Patch('holidays/:id')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Update holiday' })
  @ApiParam({ name: 'id', description: 'Holiday ID' })
  @ApiOkResponse({ description: 'Holiday updated successfully' })
  @ApiBody({ type: UpdateHolidayDto })
  updateHoliday(
    @Param('id') id: string,
    @Body() updateHolidayDto: UpdateHolidayDto,
  ) {
    return this.settingsService.updateHoliday(id, updateHolidayDto);
  }

  @Delete('holidays/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Delete holiday' })
  @ApiParam({ name: 'id', description: 'Holiday ID' })
  @ApiResponse({ status: 204, description: 'Holiday deleted successfully' })
  deleteHoliday(@Param('id') id: string) {
    return this.settingsService.deleteHoliday(id);
  }

  @Get('can-bot-reply')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Check if bot can reply based on settings' })
  @ApiOkResponse({ description: 'Returns boolean indicating if bot can reply' })
  findAll() {
    return this.settingsService.canBotReply();
  }
}