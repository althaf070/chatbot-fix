import { Controller, Get, Post, Body, Patch, Param, Delete, Query, UseInterceptors } from '@nestjs/common';
import { TasksService } from './tasks.service';
import { CreateTaskDto } from './dto/create-task.dto';
import { UpdateTaskDto } from './dto/update-task.dto';
import { QueryTasksDto } from './dto/query-tasks.dto';
import { PaginationInterceptor } from '../../common/interceptors/pagination-interceptor';
import { ApiTags, ApiOperation, ApiResponse, ApiParam, ApiBody, ApiQuery } from '@nestjs/swagger';
import { Task } from '@prisma/client';
import { TasksPaginatedResponse } from './dto/task-response.dto';

@ApiTags('Tasks')
@Controller('tasks')
export class TasksController {
  constructor(private readonly tasksService: TasksService) {}

  @Post()
  @ApiOperation({ summary: 'Create a new task' })
  @ApiBody({ type: CreateTaskDto })
  @ApiResponse({ status: 201, description: 'The task has been successfully created.', type: Object })
  create(@Body() createTaskDto: CreateTaskDto) {
    return this.tasksService.create(createTaskDto);
  }

  @Get()
  @UseInterceptors(PaginationInterceptor)
  @ApiOperation({ 
    summary: 'Get tasks with advanced filtering, searching, and pagination',
    description: `
      Retrieve tasks with comprehensive filtering options:
      - **Pagination**: Control page size and number
      - **Search**: Full-text search across title and description
      - **Filtering**: Filter by status, priority, assignee, contact, campaign, dates
      - **Sorting**: Sort by various fields in ascending or descending order
      - **Relations**: Choose which related data to include
    `
  })
  @ApiQuery({ type: QueryTasksDto })
  @ApiResponse({ 
    status: 200, 
    description: 'Paginated list of tasks with metadata',
    schema: {
      type: 'object',
      properties: {
        data: {
          type: 'array',
          items: { type: 'object' }
        },
        meta: {
          type: 'object',
          properties: {
            total: { type: 'number' },
            page: { type: 'number' },
            limit: { type: 'number' },
            totalPages: { type: 'number' },
            hasNextPage: { type: 'boolean' },
            hasPrevPage: { type: 'boolean' }
          }
        }
      }
    }
  })
  async findAll(@Query() queryDto: QueryTasksDto): Promise<TasksPaginatedResponse> {
    return this.tasksService.findAll(queryDto);
  }

  @Get('simple')
  @ApiOperation({ 
    summary: 'Get all tasks (simple list without pagination)',
    description: 'Returns a simple array of all tasks for backward compatibility'
  })
  @ApiResponse({ status: 200, description: 'Simple list of all tasks', type: [Object] })
  findAllSimple(): Promise<Task[]> {
    return this.tasksService.findAllSimple();
  }

  @Get('analytics')
  @ApiOperation({ summary: 'Get task analytics and statistics' })
  @ApiResponse({
    status: 200,
    description: 'Task analytics data',
    schema: {
      type: 'object',
      properties: {
        total: { type: 'number' },
        byStatus: { type: 'object' },
        byPriority: { type: 'object' },
        overdue: { type: 'number' },
        dueToday: { type: 'number' },
        dueThisWeek: { type: 'number' }
      }
    }
  })
  getAnalytics() {
    return this.tasksService.getTasksAnalytics();
  }

  @Get('overdue')
  @UseInterceptors(PaginationInterceptor)
  @ApiOperation({ summary: 'Get overdue tasks' })
  @ApiQuery({ type: QueryTasksDto })
  @ApiResponse({ status: 200, description: 'Paginated list of overdue tasks' })
  findOverdueTasks(@Query() queryDto: QueryTasksDto): Promise<TasksPaginatedResponse> {
    return this.tasksService.findOverdueTasks(queryDto);
  }

  @Get('assignee/:assigneeId')
  @UseInterceptors(PaginationInterceptor)
  @ApiOperation({ summary: 'Get tasks by assignee ID' })
  @ApiParam({ name: 'assigneeId', description: 'Assignee ID', type: String })
  @ApiQuery({ type: QueryTasksDto })
  @ApiResponse({ status: 200, description: 'Paginated list of tasks for the assignee' })
  findTasksByAssignee(
    @Param('assigneeId') assigneeId: string,
    @Query() queryDto: QueryTasksDto,
  ): Promise<TasksPaginatedResponse> {
    return this.tasksService.findTasksByAssignee(assigneeId, queryDto);
  }

  @Get('contact/:contactId')
  @UseInterceptors(PaginationInterceptor)
  @ApiOperation({ summary: 'Get tasks by contact ID' })
  @ApiParam({ name: 'contactId', description: 'Contact ID', type: String })
  @ApiQuery({ type: QueryTasksDto })
  @ApiResponse({ status: 200, description: 'Paginated list of tasks for the contact' })
  findTasksByContact(
    @Param('contactId') contactId: string,
    @Query() queryDto: QueryTasksDto,
  ): Promise<TasksPaginatedResponse> {
    return this.tasksService.findTasksByContact(contactId, queryDto);
  }

  @Get('campaign/:campaignId')
  @UseInterceptors(PaginationInterceptor)
  @ApiOperation({ summary: 'Get tasks by campaign ID' })
  @ApiParam({ name: 'campaignId', description: 'Campaign ID', type: String })
  @ApiQuery({ type: QueryTasksDto })
  @ApiResponse({ status: 200, description: 'Paginated list of tasks for the campaign' })
  findTasksByCampaign(
    @Param('campaignId') campaignId: string,
    @Query() queryDto: QueryTasksDto,
  ): Promise<TasksPaginatedResponse> {
    return this.tasksService.findTasksByCampaign(campaignId, queryDto);
  }

  @Get('search')
  @UseInterceptors(PaginationInterceptor)
  @ApiOperation({ summary: 'Search tasks by text' })
  @ApiQuery({ name: 'q', description: 'Search term', required: true, type: String })
  @ApiQuery({ type: QueryTasksDto })
  @ApiResponse({ status: 200, description: 'Paginated list of matching tasks' })
  searchTasks(
    @Query('q') searchTerm: string,
    @Query() queryDto: QueryTasksDto,
  ): Promise<TasksPaginatedResponse> {
    return this.tasksService.searchTasks(searchTerm, queryDto);
  }

  @Get('dashboard/personal/:userId')
  @ApiOperation({ 
    summary: 'Get personalized dashboard for a user',
    description: 'Returns organized task data for user dashboard with pending, overdue, due this week, and recently completed tasks'
  })
  @ApiParam({ name: 'userId', description: 'User ID', type: String })
  @ApiResponse({ 
    status: 200, 
    description: 'Personal dashboard data',
    schema: {
      type: 'object',
      properties: {
        pending: { type: 'array' },
        overdue: { type: 'array' },
        dueThisWeek: { type: 'array' },
        recentlyCompleted: { type: 'array' },
        counts: { type: 'object' }
      }
    }
  })
  getPersonalDashboard(@Param('userId') userId: string) {
    return this.tasksService.getPersonalDashboard(userId);
  }

  @Get('smart-search')
  @UseInterceptors(PaginationInterceptor)
  @ApiOperation({ 
    summary: 'Smart search with intelligent defaults',
    description: 'Performs search with smart defaults and optional additional filters'
  })
  @ApiQuery({ name: 'q', description: 'Search term', required: true, type: String })
  @ApiQuery({ type: QueryTasksDto })
  @ApiResponse({ status: 200, description: 'Smart search results' })
  smartSearch(
    @Query('q') searchTerm: string,
    @Query() filters: QueryTasksDto,
  ): Promise<TasksPaginatedResponse> {
    return this.tasksService.smartSearch(searchTerm, filters);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get a task by ID' })
  @ApiParam({ name: 'id', description: 'Task ID', type: String })
  @ApiResponse({ status: 200, description: 'The found task', type: Object })
  @ApiResponse({ status: 404, description: 'Task not found' })
  findOne(@Param('id') id: string) {
    return this.tasksService.findOne(id);
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Update a task by ID' })
  @ApiParam({ name: 'id', description: 'Task ID', type: String })
  @ApiBody({ type: UpdateTaskDto })
  @ApiResponse({ status: 200, description: 'The updated task', type: Object })
  @ApiResponse({ status: 404, description: 'Task not found' })
  update(@Param('id') id: string, @Body() updateTaskDto: UpdateTaskDto) {
    return this.tasksService.update(id, updateTaskDto);
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Delete a task by ID' })
  @ApiParam({ name: 'id', description: 'Task ID', type: String })
  @ApiResponse({ status: 200, description: 'The deleted task', type: Object })
  @ApiResponse({ status: 404, description: 'Task not found' })
  remove(@Param('id') id: string) {
    return this.tasksService.remove(id);
  }
}
