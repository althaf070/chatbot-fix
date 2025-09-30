import { CurrentUser } from './../../common/decoraters/current-user.decorater';
import { Controller, Get, Post, Body, Patch, Param, Delete, Query } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiResponse, ApiParam, ApiBearerAuth, ApiQuery } from '@nestjs/swagger';
import { NotesService } from './notes.service';
import { CreateNoteDto } from './dto/create-note.dto';
import { UpdateNoteDto } from './dto/update-note.dto';

@ApiTags('notes')
@ApiBearerAuth()
@Controller('notes')
export class NotesController {
  constructor(private readonly notesService: NotesService) {}

  @Post()
  @ApiOperation({ summary: 'Create a new note' })
  @ApiResponse({ status: 201, description: 'Note created successfully' })
  @ApiResponse({ status: 400, description: 'Bad request' })
  create(@Body() createNoteDto: CreateNoteDto, @CurrentUser('id') userId: string) {
    return this.notesService.create(createNoteDto, userId);
  }

  @Get()
  @ApiOperation({ summary: 'Get all notes with optional filtering' })
  @ApiQuery({ name: 'taskId', required: false, type: String, description: 'Filter by task ID' })
  @ApiQuery({ name: 'leadId', required: false, type: String, description: 'Filter by lead ID' })
  @ApiQuery({ name: 'isPrivate', required: false, type: Boolean, description: 'Filter by privacy status' })
  @ApiQuery({ name: 'search', required: false, type: String, description: 'Search in content or author name' })
  @ApiResponse({ status: 200, description: 'Notes retrieved successfully' })
  findAll(
    @Query('taskId') taskId?: string,
    @Query('leadId') leadId?: string,
    @Query('isPrivate') isPrivate?: string,
    @Query('search') search?: string,
    @CurrentUser('id') userId?: string,
  ) {
    const filters = {
      taskId,
      leadId,
      isPrivate: isPrivate !== undefined ? isPrivate === 'true' : undefined,
      search,
    };
    return this.notesService.findAll(filters, userId!);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get a note by ID' })
  @ApiParam({ name: 'id', description: 'Note ID' })
  @ApiResponse({ status: 200, description: 'Note retrieved successfully' })
  @ApiResponse({ status: 404, description: 'Note not found' })
  findOne(@Param('id') id: string) {
    return this.notesService.findOne(id);
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Update a note' })
  @ApiParam({ name: 'id', description: 'Note ID' })
  @ApiResponse({ status: 200, description: 'Note updated successfully' })
  @ApiResponse({ status: 404, description: 'Note not found' })
  update(@Param('id') id: string, @Body() updateNoteDto: UpdateNoteDto) {
    return this.notesService.update(id, updateNoteDto);
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Delete a note' })
  @ApiParam({ name: 'id', description: 'Note ID' })
  @ApiResponse({ status: 200, description: 'Note deleted successfully' })
  @ApiResponse({ status: 404, description: 'Note not found' })
  remove(@Param('id') id: string) {
    return this.notesService.remove(id);
  }
}