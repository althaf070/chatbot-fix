import { 
  Controller, 
  Get, 
  Post, 
  Body, 
  Patch, 
  Param, 
  Delete, 
  Query 
} from '@nestjs/common';
import { ApiTags, ApiOperation, ApiResponse, ApiQuery, ApiParam } from '@nestjs/swagger';
import { FollowupService } from './followup.service';
import { CreateFollowupDto } from './dto/create-followup.dto';
import { UpdateFollowupDto } from './dto/update-followup.dto';

@ApiTags('Followup')
@Controller('followup')
export class FollowupController {
  constructor(private readonly followupService: FollowupService) {}

  @Post()
  @ApiOperation({ summary: 'Create a new follow-up' })
  @ApiResponse({ status: 201, description: 'The follow-up has been successfully created.' })
  @ApiResponse({ status: 400, description: 'Invalid input.' })
  create(@Body() createFollowupDto: CreateFollowupDto) {
    console.log("payload of follwp",createFollowupDto.title);
    
    return this.followupService.create(createFollowupDto);
  }

  @Get()
  @ApiOperation({ summary: 'Get all follow-ups with optional filters' })
  @ApiQuery({ name: 'page', required: false, type: Number, description: 'Page number' })
  @ApiQuery({ name: 'pageSize', required: false, type: Number, description: 'Number of items per page' })
  @ApiQuery({ name: 'status', required: false, type: String, description: 'Status filter' })
  @ApiQuery({ name: 'assigneeId', required: false, type: String, description: 'Assignee user ID filter' })
  @ApiQuery({ name: 'leadId', required: false, type: String, description: 'Contact ID filter' })
  @ApiQuery({ name: 'search', required: false, type: String, description: 'Search by title or description' })
  @ApiResponse({ status: 200, description: 'List of follow-ups.' })
  findAll(
    @Query('page') page?: number,
    @Query('pageSize') pageSize?: number,
    @Query('status') status?: string,
    @Query('assigneeId') assigneeId?: string,
    @Query('leadId') leadId?: string,
    @Query('search') search?: string,
    @Query('orderBy') orderBy?: string,
  ) {
    // Parse orderBy if provided as JSON string
    let parsedOrderBy: any = undefined;
    if (orderBy) {
      try {
        parsedOrderBy = JSON.parse(orderBy);
      } catch {
        parsedOrderBy = undefined;
      }
    }
    return this.followupService.findAll({
      page: page ? Number(page) : undefined,
      pageSize: pageSize ? Number(pageSize) : undefined,
      status,
      assigneeId,
      leadID: leadId,
      search,
      orderBy: parsedOrderBy,
    });
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get a follow-up by ID' })
  @ApiParam({ name: 'id', type: String, description: 'Follow-up ID' })
  @ApiResponse({ status: 200, description: 'The follow-up.' })
  @ApiResponse({ status: 404, description: 'Follow-up not found.' })
  findOne(@Param('id') id: string) {
    return this.followupService.findOne(id);
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Update a follow-up by ID' })
  @ApiParam({ name: 'id', type: String, description: 'Follow-up ID' })
  @ApiResponse({ status: 200, description: 'The updated follow-up.' })
  @ApiResponse({ status: 404, description: 'Follow-up not found.' })
  update(
    @Param('id') id: string, 
    @Body() updateFollowupDto: UpdateFollowupDto
  ) {
    return this.followupService.update(id, updateFollowupDto);
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Delete a follow-up by ID' })
  @ApiParam({ name: 'id', type: String, description: 'Follow-up ID' })
  @ApiResponse({ status: 200, description: 'The follow-up has been deleted.' })
  @ApiResponse({ status: 404, description: 'Follow-up not found.' })
  remove(@Param('id') id: string) {
    return this.followupService.remove(id);
  }
}
