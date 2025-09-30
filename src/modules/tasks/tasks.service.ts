import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Task, Prisma } from '@prisma/client';
import { CreateTaskDto } from './dto/create-task.dto';
import { UpdateTaskDto } from './dto/update-task.dto';
import { QueryTasksDto } from './dto/query-tasks.dto';
import { TaskWithRelations, TasksPaginatedResponse } from './dto/task-response.dto';
import { PrismaService } from 'src/prisma/prisma.service';
import { TaskQueryBuilderService } from './services/task-query-builder.service';

@Injectable()
export class TasksService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly queryBuilder: TaskQueryBuilderService,
  ) {}

async create(createTaskDto: CreateTaskDto): Promise<{ success: boolean; message: string; task?: Task }> {
  const { dueDate, completedAt, messageId, ...rest } = createTaskDto;

  if (messageId) {
    const existingTask = await this.prisma.task.findUnique({
      where: { messageId },
      select: { id: true, title: true },
    });

    if (existingTask) {
      return {
        success: false,
        message: `Task with this message already exists`,
      };
    }
  }

  const newTask = await this.prisma.task.create({
    data: {
      ...rest,
      messageId,
      dueDate: dueDate ? new Date(dueDate) : undefined,
      completedAt: completedAt ? new Date(completedAt) : undefined,
    },
  });

  return {
    success: true,
    message: "Task created successfully",
    task: newTask,
  };
}


  async findAll(queryDto?: QueryTasksDto): Promise<TasksPaginatedResponse> {
    const {
      page = 1,
      limit = 20,
      search,
      status,
      priority,
      assigneeId,
      contactId,
      campaignId,
      messageId,
      createdAfter,
      createdBefore,
      dueAfter,
      dueBefore,
      hasAssignee,
      hasDueDate,
      isOverdue,
      sortBy = 'createdAt',
      sortOrder = 'desc',
      includeAssignee = true,
      includeContact = false,
      includeCampaign = false,
      includeNotesCount = false,
    } = queryDto || {};

    // Build where clause for filtering
    const where: Prisma.TaskWhereInput = this.buildWhereClause({
      search,
      status,
      priority,
      assigneeId,
      contactId,
      campaignId,
      messageId,
      createdAfter,
      createdBefore,
      dueAfter,
      dueBefore,
      hasAssignee,
      hasDueDate,
      isOverdue,
    });

    // Build include clause for relations
    const include = this.buildIncludeClause({
      includeAssignee,
      includeContact,
      includeCampaign,
      includeNotesCount,
    });

    // Build order by clause
    const orderBy = this.buildOrderByClause(sortBy, sortOrder);

    // Calculate pagination
    const skip = (page - 1) * limit;
    const take = limit;

    // Execute queries in parallel
    const [tasks, total] = await Promise.all([
      this.prisma.task.findMany({
        where,
        include,
        orderBy,
        skip,
        take,
      }),
      this.prisma.task.count({ where }),
    ]);

    return {
      data: tasks as TaskWithRelations[],
      total,
      page,
      limit,
    };
  }

  private buildWhereClause(filters: {
    search?: string;
    status?: string;
    priority?: string;
    assigneeId?: string;
    contactId?: string;
    campaignId?: string;
    messageId?: string;
    createdAfter?: string;
    createdBefore?: string;
    dueAfter?: string;
    dueBefore?: string;
    hasAssignee?: boolean;
    hasDueDate?: boolean;
    isOverdue?: boolean;
  }): Prisma.TaskWhereInput {
    const where: Prisma.TaskWhereInput = {};

    // Text search across title and description
    if (filters.search) {
      where.OR = [
        {
          title: {
            contains: filters.search,
            mode: 'insensitive',
          },
        },
        {
          description: {
            contains: filters.search,
            mode: 'insensitive',
          },
        },
      ];
    }

    // Status filter
    if (filters.status) {
      where.status = filters.status as any;
    }

    // Priority filter
    if (filters.priority) {
      where.priority = filters.priority as any;
    }

    // Relationship filters
    if (filters.assigneeId) {
      where.assigneeId = filters.assigneeId;
    }

    if (filters.contactId) {
      where.contactId = filters.contactId;
    }

    if (filters.campaignId) {
      where.campaignId = filters.campaignId;
    }

    if (filters.messageId) {
      where.messageId = filters.messageId;
    }

    // Date range filters
    if (filters.createdAfter || filters.createdBefore) {
      where.createdAt = {};
      if (filters.createdAfter) {
        where.createdAt.gte = new Date(filters.createdAfter);
      }
      if (filters.createdBefore) {
        where.createdAt.lte = new Date(filters.createdBefore);
      }
    }

    if (filters.dueAfter || filters.dueBefore) {
      where.dueDate = {};
      if (filters.dueAfter) {
        where.dueDate.gte = new Date(filters.dueAfter);
      }
      if (filters.dueBefore) {
        where.dueDate.lte = new Date(filters.dueBefore);
      }
    }

    // Boolean filters
    if (filters.hasAssignee !== undefined) {
      if (filters.hasAssignee) {
        where.assigneeId = { not: null };
      } else {
        where.assigneeId = null;
      }
    }

    if (filters.hasDueDate !== undefined) {
      if (filters.hasDueDate) {
        where.dueDate = { not: null };
      } else {
        where.dueDate = null;
      }
    }

    // Overdue filter
    if (filters.isOverdue !== undefined) {
      if (filters.isOverdue) {
        where.AND = [
          { dueDate: { not: null } },
          { dueDate: { lt: new Date() } },
          { status: { not: 'COMPLETED' } },
        ];
      }
    }

    return where;
  }

  private buildIncludeClause(options: {
    includeAssignee?: boolean;
    includeContact?: boolean;
    includeCampaign?: boolean;
    includeNotesCount?: boolean;
  }): Prisma.TaskInclude {
    const include: Prisma.TaskInclude = {};

    if (options.includeAssignee) {
      include.assignee = {
        select: {
          id: true,
          name: true,
          email: true,
        },
      };
    }

    if (options.includeContact) {
      include.contact = {
        select: {
          id: true,
          name: true,
          phoneNumber: true,
        },
      };
    }

    if (options.includeCampaign) {
      include.campaign = {
        select: {
          id: true,
          name: true,
          status: true,
        },
      };
    }

    if (options.includeNotesCount) {
      include._count = {
        select: {
          notes: true,
        },
      };
    }

    return include;
  }

  private buildOrderByClause(
    sortBy: string,
    sortOrder: 'asc' | 'desc',
  ): Prisma.TaskOrderByWithRelationInput[] {
    const orderBy: Prisma.TaskOrderByWithRelationInput[] = [];

    // Map sortBy to valid field names
    const validSortFields = [
      'createdAt',
      'updatedAt',
      'dueDate',
      'title',
      'status',
      'priority',
    ];

    if (validSortFields.includes(sortBy)) {
      orderBy.push({ [sortBy]: sortOrder });
    } else {
      // Default sort
      orderBy.push({ createdAt: 'desc' });
    }

    // Secondary sort for consistency
    if (sortBy !== 'createdAt') {
      orderBy.push({ createdAt: 'desc' });
    }

    return orderBy;
  }

  // Enhanced findAll method that maintains backward compatibility
  async findAllSimple(): Promise<Task[]> {
    return this.prisma.task.findMany({
      orderBy: { createdAt: 'desc' },
      include: { assignee: { select: { name: true } } },
    });
  }

  // Convenience methods for common use cases
  async findTasksByAssignee(
    assigneeId: string,
    queryDto?: Partial<QueryTasksDto>,
  ): Promise<TasksPaginatedResponse> {
    return this.findAll({
      ...queryDto,
      assigneeId,
    });
  }

  async findTasksByContact(
    contactId: string,
    queryDto?: Partial<QueryTasksDto>,
  ): Promise<TasksPaginatedResponse> {
    return this.findAll({
      ...queryDto,
      contactId,
    });
  }

  async findTasksByCampaign(
    campaignId: string,
    queryDto?: Partial<QueryTasksDto>,
  ): Promise<TasksPaginatedResponse> {
    return this.findAll({
      ...queryDto,
      campaignId,
    });
  }

  async findOverdueTasks(
    queryDto?: Partial<QueryTasksDto>,
  ): Promise<TasksPaginatedResponse> {
    return this.findAll({
      ...queryDto,
      isOverdue: true,
    });
  }

  async findTasksByStatus(
    status: string,
    queryDto?: Partial<QueryTasksDto>,
  ): Promise<TasksPaginatedResponse> {
    return this.findAll({
      ...queryDto,
      status: status as any,
    });
  }

  async searchTasks(
    searchTerm: string,
    queryDto?: Partial<QueryTasksDto>,
  ): Promise<TasksPaginatedResponse> {
    return this.findAll({
      ...queryDto,
      search: searchTerm,
    });
  }

  // Analytics methods
  async getTasksAnalytics(): Promise<{
    total: number;
    byStatus: Record<string, number>;
    byPriority: Record<string, number>;
    overdue: number;
    dueToday: number;
    dueThisWeek: number;
  }> {
    const now = new Date();
    const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const todayEnd = new Date(todayStart);
    todayEnd.setDate(todayEnd.getDate() + 1);
    
    const weekEnd = new Date(todayStart);
    weekEnd.setDate(weekEnd.getDate() + 7);

    const [total, statusCounts, priorityCounts, overdue, dueToday, dueThisWeek] =
      await Promise.all([
        this.prisma.task.count(),
        
        this.prisma.task.groupBy({
          by: ['status'],
          _count: { status: true },
        }),
        
        this.prisma.task.groupBy({
          by: ['priority'],
          _count: { priority: true },
        }),
        
        this.prisma.task.count({
          where: {
            dueDate: { lt: now },
            status: { not: 'COMPLETED' },
          },
        }),
        
        this.prisma.task.count({
          where: {
            dueDate: {
              gte: todayStart,
              lt: todayEnd,
            },
            status: { not: 'COMPLETED' },
          },
        }),
        
        this.prisma.task.count({
          where: {
            dueDate: {
              gte: todayStart,
              lt: weekEnd,
            },
            status: { not: 'COMPLETED' },
          },
        }),
      ]);

    const byStatus = statusCounts.reduce(
      (acc, item) => {
        acc[item.status] = item._count.status;
        return acc;
      },
      {} as Record<string, number>,
    );

    const byPriority = priorityCounts.reduce(
      (acc, item) => {
        acc[item.priority] = item._count.priority;
        return acc;
      },
      {} as Record<string, number>,
    );

    return {
      total,
      byStatus,
      byPriority,
      overdue,
      dueToday,
      dueThisWeek,
    };
  }

  // High-level dashboard methods using query builder
  async getPersonalDashboard(userId: string) {
    const queries = this.queryBuilder.buildPersonalDashboardQuery(userId);
    
    const [pending, overdue, dueThisWeek, completed] = await Promise.all([
      this.findAll(queries.myPending),
      this.findAll(queries.myOverdue),
      this.findAll(queries.myDueThisWeek),
      this.findAll(queries.myCompleted),
    ]);

    return {
      pending: pending.data,
      overdue: overdue.data,
      dueThisWeek: dueThisWeek.data,
      recentlyCompleted: completed.data,
      counts: {
        pending: pending.total,
        overdue: overdue.total,
        dueThisWeek: dueThisWeek.total,
        completed: completed.total,
      },
    };
  }


  async smartSearch(searchTerm: string, filters?: Partial<QueryTasksDto>) {
    const query = this.queryBuilder.buildSmartSearchQuery(searchTerm, filters);
    return this.findAll(query);
  }

  async findOne(id: string): Promise<Task> {
    const task = await this.prisma.task.findUnique({
      where: { id: String(id) },
    });
    if (!task) {
      throw new NotFoundException(`Task with id ${id} not found`);
    }
    return task;
  }

  async update(id: number | string, updateTaskDto: UpdateTaskDto): Promise<Task> {
    // Convert string dates to Date objects if present
    const { dueDate, completedAt, ...rest } = updateTaskDto;
    try {
      return await this.prisma.task.update({
        where: { id: String(id) },
        data: {
          ...rest,
          dueDate: dueDate ? new Date(dueDate) : undefined,
          completedAt: completedAt ? new Date(completedAt) : undefined,
        },
      });
    } catch (e) {
      throw new NotFoundException(`Task with id ${id} not found`);
    }
  }

  async remove(id: number | string): Promise<Task> {
    try {
      return await this.prisma.task.delete({
        where: { id: String(id) },
      });
    } catch (e) {
      throw new NotFoundException(`Task with id ${id} not found`);
    }
  }
  
}
