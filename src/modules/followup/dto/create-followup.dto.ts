import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsString, IsOptional, IsEnum, IsDateString } from 'class-validator';

export enum FollowUpStatus {
  PENDING = 'PENDING',
  IN_PROGRESS = 'IN_PROGRESS',
  COMPLETED = 'COMPLETED',
  CANCELLED = 'CANCELLED',
}

export enum FollowUpType {
  GENERAL = 'GENERAL',
  CALL = 'CALL',
  MEETING = 'MEETING',
  EMAIL = 'EMAIL',
  MESSAGE = 'MESSAGE',
  REMINDER = 'REMINDER',
}

export class CreateFollowupDto {
  @ApiProperty({ description: 'Title of the follow-up' })
  @IsString()
  title: string;

  @ApiPropertyOptional({ description: 'Description of the follow-up' })
  @IsOptional()
  @IsString()
  description?: string;

  @ApiPropertyOptional({
    description: 'Status of the follow-up',
    enum: FollowUpStatus,
    default: FollowUpStatus.PENDING,
  })
  @IsOptional()
  @IsEnum(FollowUpStatus)
  status?: FollowUpStatus;

  @ApiPropertyOptional({ description: 'Due date of the follow-up', type: String, format: 'date-time' })
  @IsOptional()
  @IsDateString()
  dueDate?: string;

  @ApiPropertyOptional({ description: 'Completion date of the follow-up', type: String, format: 'date-time' })
  @IsOptional()
  @IsDateString()
  completedAt?: string;

  @ApiPropertyOptional({
    description: 'Type of the follow-up',
    enum: FollowUpType,
    default: FollowUpType.GENERAL,
  })
  @IsOptional()
  @IsEnum(FollowUpType)
  type?: FollowUpType;

  @ApiPropertyOptional({
    description: 'Assignee user ID',
    example: 'clh1234567890abcdef',
  })
  @IsOptional()
  @IsString()
  assigneeId?: string;

  @ApiProperty({
    description: 'Lead ID',
    example: 'clh1234567890abcdef',
  })
  @IsString()
  leadId: string;
}