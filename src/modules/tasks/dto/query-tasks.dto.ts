import { TaskPriority, TaskStatus } from '@prisma/client';
import { Type, Transform } from 'class-transformer';
import { 
  IsOptional, 
  IsEnum, 
  IsString, 
  IsInt, 
  Min, 
  Max, 
  IsDateString,
  IsBoolean
} from 'class-validator';
import { ApiPropertyOptional } from '@nestjs/swagger';

export class QueryTasksDto {
  // Pagination
  @ApiPropertyOptional({ 
    description: 'Page number (1-based)', 
    default: 1, 
    minimum: 1 
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number = 1;

  @ApiPropertyOptional({ 
    description: 'Number of items per page', 
    default: 20, 
    minimum: 1, 
    maximum: 10000 
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(1000)
  limit?: number = 20;

  // Search
  @ApiPropertyOptional({ 
    description: 'Search in title and description' 
  })
  @IsOptional()
  @IsString()
  search?: string;

  // Filters
  @ApiPropertyOptional({ 
    enum: TaskStatus, 
    description: 'Filter by task status' 
  })
  @IsOptional()
  @IsEnum(TaskStatus)
  status?: TaskStatus;

  @ApiPropertyOptional({ 
    enum: TaskPriority, 
    description: 'Filter by task priority' 
  })
  @IsOptional()
  @IsEnum(TaskPriority)
  priority?: TaskPriority;

  @ApiPropertyOptional({ 
    description: 'Filter by assignee ID' 
  })
  @IsOptional()
  @IsString()
  assigneeId?: string;

  @ApiPropertyOptional({ 
    description: 'Filter by contact ID' 
  })
  @IsOptional()
  @IsString()
  contactId?: string;

  @ApiPropertyOptional({ 
    description: 'Filter by campaign ID' 
  })
  @IsOptional()
  @IsString()
  campaignId?: string;

  @ApiPropertyOptional({ 
    description: 'Filter by message ID' 
  })
  @IsOptional()
  @IsString()
  messageId?: string;

  // Date filters
  @ApiPropertyOptional({ 
    type: String, 
    format: 'date-time', 
    description: 'Filter tasks created after this date (ISO 8601)' 
  })
  @IsOptional()
  @IsDateString()
  createdAfter?: string;

  @ApiPropertyOptional({ 
    type: String, 
    format: 'date-time', 
    description: 'Filter tasks created before this date (ISO 8601)' 
  })
  @IsOptional()
  @IsDateString()
  createdBefore?: string;

  @ApiPropertyOptional({ 
    type: String, 
    format: 'date-time', 
    description: 'Filter tasks due after this date (ISO 8601)' 
  })
  @IsOptional()
  @IsDateString()
  dueAfter?: string;

  @ApiPropertyOptional({ 
    type: String, 
    format: 'date-time', 
    description: 'Filter tasks due before this date (ISO 8601)' 
  })
  @IsOptional()
  @IsDateString()
  dueBefore?: string;

  // Boolean filters
  @ApiPropertyOptional({ 
    description: 'Filter tasks that have assignee' 
  })
  @IsOptional()
  @Transform(({ value }) => {
    if (value === 'true') return true;
    if (value === 'false') return false;
    return value;
  })
  @IsBoolean()
  hasAssignee?: boolean;

  @ApiPropertyOptional({ 
    description: 'Filter tasks that have due date' 
  })
  @IsOptional()
  @Transform(({ value }) => {
    if (value === 'true') return true;
    if (value === 'false') return false;
    return value;
  })
  @IsBoolean()
  hasDueDate?: boolean;

  @ApiPropertyOptional({ 
    description: 'Filter overdue tasks' 
  })
  @IsOptional()
  @Transform(({ value }) => {
    if (value === 'true') return true;
    if (value === 'false') return false;
    return value;
  })
  @IsBoolean()
  isOverdue?: boolean;

  // Sorting
  @ApiPropertyOptional({ 
    description: 'Sort field', 
    enum: ['createdAt', 'updatedAt', 'dueDate', 'priority', 'title', 'status'],
    default: 'createdAt'
  })
  @IsOptional()
  @IsString()
  sortBy?: string = 'createdAt';

  @ApiPropertyOptional({ 
    description: 'Sort order', 
    enum: ['asc', 'desc'],
    default: 'desc'
  })
  @IsOptional()
  @IsString()
  sortOrder?: 'asc' | 'desc' = 'desc';

  // Include relations
  @ApiPropertyOptional({ 
    description: 'Include assignee information' 
  })
  @IsOptional()
  @Transform(({ value }) => {
    if (value === 'true') return true;
    if (value === 'false') return false;
    return value;
  })
  @IsBoolean()
  includeAssignee?: boolean = true;

  @ApiPropertyOptional({ 
    description: 'Include contact information' 
  })
  @IsOptional()
  @Transform(({ value }) => {
    if (value === 'true') return true;
    if (value === 'false') return false;
    return value;
  })
  @IsBoolean()
  includeContact?: boolean = false;

  @ApiPropertyOptional({ 
    description: 'Include campaign information' 
  })
  @IsOptional()
  @Transform(({ value }) => {
    if (value === 'true') return true;
    if (value === 'false') return false;
    return value;
  })
  @IsBoolean()
  includeCampaign?: boolean = false;

  @ApiPropertyOptional({ 
    description: 'Include notes count' 
  })
  @IsOptional()
  @Transform(({ value }) => {
    if (value === 'true') return true;
    if (value === 'false') return false;
    return value;
  })
  @IsBoolean()
  includeNotesCount?: boolean = false;
}