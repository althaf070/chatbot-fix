import { Task } from '@prisma/client';
import { ApiProperty } from '@nestjs/swagger';

export interface TaskWithRelations extends Task {
  assignee?: {
    id: string;
    name: string;
    email: string;
  };
  contact?: {
    id: string;
    name: string;
    phoneNumber: string;
  };
  campaign?: {
    id: string;
    name: string;
    status: string;
  };
  message?: {
    id: string;
    content: string;
  };
  _count?: {
    notes: number;
  };
}

export interface TasksPaginatedResponse {
  data: TaskWithRelations[];
  total: number;
  page: number;
  limit: number;
}

export class TaskFilters {
  @ApiProperty({ required: false })
  search?: string;

  @ApiProperty({ required: false })
  status?: string;

  @ApiProperty({ required: false })
  priority?: string;

  @ApiProperty({ required: false })
  assigneeId?: string;

  @ApiProperty({ required: false })
  contactId?: string;

  @ApiProperty({ required: false })
  campaignId?: string;

  @ApiProperty({ required: false })
  hasAssignee?: boolean;

  @ApiProperty({ required: false })
  hasDueDate?: boolean;

  @ApiProperty({ required: false })
  isOverdue?: boolean;

  @ApiProperty({ required: false })
  createdAfter?: string;

  @ApiProperty({ required: false })
  createdBefore?: string;

  @ApiProperty({ required: false })
  dueAfter?: string;

  @ApiProperty({ required: false })
  dueBefore?: string;
}