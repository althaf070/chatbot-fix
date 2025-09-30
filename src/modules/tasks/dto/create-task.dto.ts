import { TaskPriority, TaskStatus } from '@prisma/client';
import { IsString, IsOptional, IsEnum, IsDateString } from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class CreateTaskDto {
  @ApiProperty({ description: 'Title of the task' })
  @IsString()
  title: string;

  @ApiPropertyOptional({ description: 'Description of the task' })
  @IsOptional()
  @IsString()
  description?: string;

  @ApiPropertyOptional({ enum: TaskStatus, description: 'Status of the task', default: TaskStatus.PENDING })
  @IsOptional()
  @IsEnum(TaskStatus)
  status?: TaskStatus;

  @ApiPropertyOptional({ enum: TaskPriority, description: 'Priority of the task', default: TaskPriority.MEDIUM })
  @IsOptional()
  @IsEnum(TaskPriority)
  priority?: TaskPriority;

  @ApiPropertyOptional({ type: String, format: 'date-time', description: 'Due date of the task (ISO 8601 string)' })
  @IsOptional()
  @IsDateString()
  dueDate?: string;

  @ApiPropertyOptional({ type: String, format: 'date-time', description: 'Completion date of the task (ISO 8601 string)' })
  @IsOptional()
  @IsDateString()
  completedAt?: string;

  @ApiPropertyOptional({ description: 'ID of the user assigned to the task' })
  @IsOptional()
  @IsString()
  assigneeId?: string;
  @ApiPropertyOptional({ description: 'ID of the cmapaignid' })
  @IsOptional()
  @IsString()
campaignId?: string;

  @ApiPropertyOptional({ description: 'ID of the contact related to the task' })
  @IsOptional()
  @IsString()
  contactId?: string;

  @ApiPropertyOptional({ description: 'ID of the message related to the task' })
  @IsOptional()
  @IsString()
  messageId?: string;
}
