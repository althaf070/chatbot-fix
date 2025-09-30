import { Controller, Get, Post, Body, Patch, Param, Delete } from '@nestjs/common';
import { LabelService } from './label.service';
import { ApiTags, ApiOperation, ApiResponse, ApiParam, ApiBody } from '@nestjs/swagger';

class LabelDto {
  name: string;
}

class LabelResponseDto {
  id: string;
  name: string;
}

@ApiTags('Label')
@Controller('label')
export class LabelController {
  constructor(private readonly labelService: LabelService) {}

  @Post()
  @ApiOperation({ summary: 'Create a new label' })
  @ApiBody({ type: LabelDto, description: 'Label name' })
  @ApiResponse({ status: 201, description: 'Label created', type: LabelResponseDto })
  @ApiResponse({ status: 400, description: 'Label with this name already exists' })
  create(@Body('name') name: string) {
    return this.labelService.create(name);
  }

  @Get()
  @ApiOperation({ summary: 'Get all labels' })
  @ApiResponse({ status: 200, description: 'List of labels', type: [LabelResponseDto] })
  findAll() {
    return this.labelService.findAll();
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get a label by id' })
  @ApiParam({ name: 'id', description: 'Label id' })
  @ApiResponse({ status: 200, description: 'Label found', type: LabelResponseDto })
  @ApiResponse({ status: 404, description: 'Label not found' })
  findOne(@Param('id') id: string) {
    return this.labelService.findOne(id);
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Update a label by id' })
  @ApiParam({ name: 'id', description: 'Label id' })
  @ApiBody({ type: LabelDto, description: 'New label name' })
  @ApiResponse({ status: 200, description: 'Label updated', type: LabelResponseDto })
  @ApiResponse({ status: 400, description: 'Label with this name already exists' })
  @ApiResponse({ status: 404, description: 'Label not found' })
  update(@Param('id') id: string, @Body('name') name: string) {
    return this.labelService.update(id, name);
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Delete a label by id' })
  @ApiParam({ name: 'id', description: 'Label id' })
  @ApiResponse({ status: 200, description: 'Label deleted', type: LabelResponseDto })
  @ApiResponse({ status: 404, description: 'Label not found' })
  remove(@Param('id') id: string) {
    return this.labelService.remove(id);
  }
}
