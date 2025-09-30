import { Injectable } from '@nestjs/common';
import { QueryTasksDto } from '../dto/query-tasks.dto';
import { TaskStatus, TaskPriority } from '@prisma/client';

@Injectable()
export class TaskQueryBuilderService {

  buildPersonalDashboardQuery(userId: string): {
    myPending: QueryTasksDto;
    myOverdue: QueryTasksDto;
    myDueThisWeek: QueryTasksDto;
    myCompleted: QueryTasksDto;
  } {
    const baseQuery: Partial<QueryTasksDto> = {
      assigneeId: userId,
      includeAssignee: true,
      includeContact: true,
      limit: 20,
    };

    const today = new Date();
    const weekFromNow = new Date(today.getTime() + 7 * 24 * 60 * 60 * 1000);

    return {
      myPending: {
        ...baseQuery,
        status: TaskStatus.PENDING,
        sortBy: 'dueDate',
        sortOrder: 'asc',
      } as QueryTasksDto,
      
      myOverdue: {
        ...baseQuery,
        isOverdue: true,
        sortBy: 'dueDate',
        sortOrder: 'asc',
      } as QueryTasksDto,
      
      myDueThisWeek: {
        ...baseQuery,
        dueAfter: today.toISOString(),
        dueBefore: weekFromNow.toISOString(),
        status: TaskStatus.PENDING,
        sortBy: 'dueDate',
        sortOrder: 'asc',
      } as QueryTasksDto,
      
      myCompleted: {
        ...baseQuery,
        status: TaskStatus.COMPLETED,
        sortBy: 'completedAt',
        sortOrder: 'desc',
        limit: 10,
      } as QueryTasksDto,
    };
  }

  /**
   * Build query for contact management view
   */
  buildContactTasksQuery(contactId: string, includeCompleted = false): QueryTasksDto {
    const query: QueryTasksDto = {
      contactId,
      includeAssignee: true,
      includeCampaign: true,
      sortBy: 'dueDate',
      sortOrder: 'asc',
      limit: 50,
    };

    if (!includeCompleted) {
      query.status = TaskStatus.PENDING;
    }

    return query;
  }

  /**
   * Build query for campaign follow-up tasks
   */
  buildCampaignFollowUpQuery(campaignId: string): QueryTasksDto {
    return {
      campaignId,
      includeAssignee: true,
      includeContact: true,
      sortBy: 'createdAt',
      sortOrder: 'desc',
      limit: 100,
    };
  }

  /**
   * Build query for manager oversight dashboard
   */
  buildManagerDashboardQuery(): {
    highPriorityPending: QueryTasksDto;
    overdueAcrossTeam: QueryTasksDto;
    recentlyCompleted: QueryTasksDto;
    unassignedTasks: QueryTasksDto;
  } {
    return {
      highPriorityPending: {
        priority: TaskPriority.HIGH,
        status: TaskStatus.PENDING,
        includeAssignee: true,
        includeContact: true,
        sortBy: 'dueDate',
        sortOrder: 'asc',
        limit: 25,
      },
      
      overdueAcrossTeam: {
        isOverdue: true,
        includeAssignee: true,
        includeContact: true,
        sortBy: 'dueDate',
        sortOrder: 'asc',
        limit: 50,
      },
      
      recentlyCompleted: {
        status: TaskStatus.COMPLETED,
        includeAssignee: true,
        sortBy: 'completedAt',
        sortOrder: 'desc',
        limit: 20,
      },
      
      unassignedTasks: {
        hasAssignee: false,
        status: TaskStatus.PENDING,
        sortBy: 'createdAt',
        sortOrder: 'desc',
        limit: 25,
      },
    };
  }

  /**
   * Build search query with smart defaults
   */
  buildSmartSearchQuery(
    searchTerm: string,
    filters?: Partial<QueryTasksDto>
  ): QueryTasksDto {
    return {
      search: searchTerm,
      includeAssignee: true,
      includeContact: true,
      sortBy: 'updatedAt',
      sortOrder: 'desc',
      limit: 30,
      ...filters,
    };
  }

  /**
   * Build time-based queries for reporting
   */
  buildTimeBasedQueries(timeframe: 'today' | 'week' | 'month' | 'quarter') {
    const now = new Date();
    let startDate: Date;
    let endDate = now;

    switch (timeframe) {
      case 'today':
        startDate = new Date(now.getFullYear(), now.getMonth(), now.getDate());
        break;
      case 'week':
        startDate = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
        break;
      case 'month':
        startDate = new Date(now.getFullYear(), now.getMonth(), 1);
        break;
      case 'quarter':
        const quarterStart = Math.floor(now.getMonth() / 3) * 3;
        startDate = new Date(now.getFullYear(), quarterStart, 1);
        break;
    }

    return {
      completed: {
        status: TaskStatus.COMPLETED,
        completedAt: startDate.toISOString(),
        createdBefore: endDate.toISOString(),
        includeAssignee: true,
        sortBy: 'completedAt',
        sortOrder: 'desc',
        limit: 100,
      } as QueryTasksDto,
      
      created: {
        createdAfter: startDate.toISOString(),
        createdBefore: endDate.toISOString(),
        includeAssignee: true,
        sortBy: 'createdAt',
        sortOrder: 'desc',
        limit: 100,
      } as QueryTasksDto,
    };
  }

  /**
   * Build performance tracking queries
   */
  buildPerformanceQueries(assigneeId?: string) {
    const baseQuery = assigneeId ? { assigneeId } : {};
    
    return {
      efficiency: {
        ...baseQuery,
        status: TaskStatus.COMPLETED,
        includeAssignee: true,
        sortBy: 'completedAt',
        sortOrder: 'desc',
        limit: 50,
      } as QueryTasksDto,
      
      workload: {
        ...baseQuery,
        status: TaskStatus.PENDING,
        includeAssignee: true,
        sortBy: 'dueDate',
        sortOrder: 'asc',
        limit: 100,
      } as QueryTasksDto,
      
      quality: {
        ...baseQuery,
        priority: TaskPriority.HIGH,
        includeAssignee: true,
        includeNotesCount: true,
        sortBy: 'updatedAt',
        sortOrder: 'desc',
        limit: 30,
      } as QueryTasksDto,
    };
  }

  /**
   * Validate and sanitize query parameters
   */
  sanitizeQuery(query: Partial<QueryTasksDto>): QueryTasksDto {
    const sanitized: QueryTasksDto = {
      page: Math.max(1, query.page || 1),
      limit: Math.min(100, Math.max(1, query.limit || 20)),
      sortBy: this.validateSortField(query.sortBy) ? query.sortBy : 'createdAt',
      sortOrder: query.sortOrder === 'asc' ? 'asc' : 'desc',
      includeAssignee: query.includeAssignee !== false,
      includeContact: query.includeContact === true,
      includeCampaign: query.includeCampaign === true,
      includeNotesCount: query.includeNotesCount === true,
    };

    // Copy over valid filters
    if (query.search?.trim()) sanitized.search = query.search.trim();
    if (query.status) sanitized.status = query.status;
    if (query.priority) sanitized.priority = query.priority;
    if (query.assigneeId) sanitized.assigneeId = query.assigneeId;
    if (query.contactId) sanitized.contactId = query.contactId;
    if (query.campaignId) sanitized.campaignId = query.campaignId;
    if (query.messageId) sanitized.messageId = query.messageId;
    
    // Date filters
    if (query.createdAfter) sanitized.createdAfter = query.createdAfter;
    if (query.createdBefore) sanitized.createdBefore = query.createdBefore;
    if (query.dueAfter) sanitized.dueAfter = query.dueAfter;
    if (query.dueBefore) sanitized.dueBefore = query.dueBefore;
    
    // Boolean filters
    if (typeof query.hasAssignee === 'boolean') sanitized.hasAssignee = query.hasAssignee;
    if (typeof query.hasDueDate === 'boolean') sanitized.hasDueDate = query.hasDueDate;
    if (typeof query.isOverdue === 'boolean') sanitized.isOverdue = query.isOverdue;

    return sanitized;
  }

  private validateSortField(field?: string): boolean {
    const validFields = ['createdAt', 'updatedAt', 'dueDate', 'priority', 'title', 'status'];
    return validFields.includes(field || '');
  }
}