import { Controller, Get, Post, Body, Patch, Param, Delete, HttpStatus, HttpCode } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiResponse, ApiParam, ApiBody } from '@nestjs/swagger';
import { ApiTokenService } from './apitoken.service';
import { CreateApitokenDto } from './dto/create-apitoken.dto';
import { UpdateApitokenDto } from './dto/update-apitoken.dto';

@ApiTags('Settings - API Tokens')
@Controller('settings/apitoken')
export class ApitokenController {
  constructor(private readonly apitokenService: ApiTokenService) {}

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Create a new API token' })
  @ApiBody({ type: CreateApitokenDto })
  @ApiResponse({ status: 201, description: 'API token successfully created.' })
  @ApiResponse({ status: 409, description: 'Token with this name already exists.' })
  create(@Body() createApitokenDto: CreateApitokenDto) {
    const { name, description } = createApitokenDto;
    return this.apitokenService.create(name, description);
  }

  @Get()
  @ApiOperation({ summary: 'Get all active API tokens' })
  @ApiResponse({ status: 200, description: 'Return all active API tokens.' })
  findAll() {
    return this.apitokenService.findAll();
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get an API token by ID' })
  @ApiParam({ name: 'id', description: 'API token ID' })
  @ApiResponse({ status: 200, description: 'Return the API token.' })
  @ApiResponse({ status: 404, description: 'API token not found.' })
  findOne(@Param('id') id: string) {
    return this.apitokenService.findOne(id);
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Update an API token' })
  @ApiParam({ name: 'id', description: 'API token ID' })
  @ApiBody({ type: UpdateApitokenDto })
  @ApiResponse({ status: 200, description: 'API token successfully updated.' })
  @ApiResponse({ status: 404, description: 'API token not found.' })
  update(@Param('id') id: string, @Body() updateApitokenDto: UpdateApitokenDto) {
    return this.apitokenService.update(id, updateApitokenDto);
  }

  @Patch('revoke/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Revoke an API token' })
  @ApiParam({ name: 'id', description: 'API token ID' })
  @ApiResponse({ status: 204, description: 'API token successfully revoked.' })
  @ApiResponse({ status: 404, description: 'API token not found.' })
  remove(@Param('id') id: string) {
    return this.apitokenService.revoke(id);
  }
}