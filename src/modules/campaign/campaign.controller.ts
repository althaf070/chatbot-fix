import {
  Controller,
  Get,
  Post,
  Body,
  Patch,
  Param,
  Delete,
  HttpCode,
  HttpStatus,
  Query,
} from '@nestjs/common';
import { CampaignService } from './campaign.service';
import { CreateCampaignDto } from './dto/create-campaign.dto';
import { UpdateCampaignDto } from './dto/update-campaign.dto';
import {
  ApiTags,
  ApiOperation,
  ApiResponse,
  ApiParam,
  ApiBody,
  ApiQuery,
} from '@nestjs/swagger';
import { CurrentUser } from 'src/common/decoraters/current-user.decorater';
import { AuthProtected } from 'src/common/decoraters/auth-protected.decorater';

@ApiTags('Campaigns') // Groups under "Campaigns" section in Swagger UI
@Controller('campaigns')
@AuthProtected()
export class CampaignController {
  constructor(private readonly campaignService: CampaignService) {}

  @Post()
  @ApiOperation({ summary: 'Create a new campaign' })
  @ApiBody({ type: CreateCampaignDto })
  @ApiResponse({ status: 201, description: 'Campaign created successfully.' })
  @ApiResponse({ status: 400, description: 'Validation error.' })
  create(@Body() createCampaignDto: CreateCampaignDto, @CurrentUser('id') userId: string) {
    
    return this.campaignService.create(createCampaignDto, userId);
  }

  @Get()
  @ApiOperation({ summary: 'Get all campaigns' })
  @ApiResponse({ status: 200, description: 'List of all campaigns.' })
  findAll() {
    return this.campaignService.findAll();
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get a campaign by ID' })
  @ApiParam({ name: 'id', type: String })
  @ApiResponse({ status: 200, description: 'Campaign found.' })
  @ApiResponse({ status: 404, description: 'Campaign not found.' })
  findOne(@Param('id') id: string) {
    return this.campaignService.findOne(id);
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Update a campaign by ID' })
  @ApiParam({ name: 'id', type: String })
  @ApiBody({ type: UpdateCampaignDto })
  @ApiResponse({ status: 200, description: 'Campaign updated successfully.' })
  @ApiResponse({ status: 404, description: 'Campaign not found.' })
  update(
    @Param('id') id: string,
    @Body() updateCampaignDto: UpdateCampaignDto,
  ) {
    return this.campaignService.update(id, updateCampaignDto);
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Delete a campaign by ID' })
  @ApiParam({ name: 'id', type: String })
  @ApiResponse({ status: 204, description: 'Campaign deleted successfully.' })
  @ApiResponse({ status: 404, description: 'Campaign not found.' })
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(@Param('id') id: string) {
    return this.campaignService.remove(id);
  }

  @Post(':id/recipients')
  @ApiOperation({ summary: 'Add contacts to a campaign' })
  @ApiParam({ name: 'id', type: String })
  @ApiBody({ schema: { properties: { contactIds: { type: 'array', items: { type: 'string' } } } } })
  @ApiResponse({ status: 200, description: 'Contacts added to campaign.' })
  @ApiResponse({ status: 400, description: 'Some contacts not found or error.' })
  addContacts(
    @Param('id') id: string,
    @Body('contactIds') contactIds: string[],
  ) {
    return this.campaignService.addContacts(id, contactIds);
  }

  @Get(':id/recipients')
  @ApiOperation({ summary: 'Get recipients of a campaign' })
  @ApiParam({ name: 'id', type: String })
  @ApiQuery({ name: 'page', type: Number, required: false, description: 'Page number for pagination' })
  @ApiQuery({ name: 'limit', type: Number, required: false, description: 'Number of items per page' })
  @ApiResponse({ status: 200, description: 'List of campaign recipients.' })
  @ApiResponse({ status: 404, description: 'Campaign not found.' })
  getRecipients(
    @Param('id') id: string,
    @Query('page') page?: number,
    @Query('limit') limit?: number,
  ) {
    return this.campaignService.getRecipients(id, page, limit);
  }
  @Delete('recipients/:id')
  @ApiOperation({ summary: 'Delete a campaign recipient by ID' })
  @ApiParam({ name: 'id', type: String, description: 'Recipient ID' })
  @ApiResponse({ status: 200, description: 'Recipient deleted successfully.' })
  @ApiResponse({ status: 400, description: 'No recipient found with this id.' })
  deleteRecipient(@Param('id') id: string) {
    return this.campaignService.deleteRecipient(id);
  }
  @Get(':id/status')
  @ApiOperation({ summary: 'Get campaign status and statistics by ID' })
  @ApiParam({ name: 'id', type: String, description: 'Campaign ID' })
  @ApiResponse({ status: 200, description: 'Campaign status and statistics returned.' })
  @ApiResponse({ status: 404, description: 'Campaign not found.' })
  getCampaignStatus(@Param('id') id: string) {
    return this.campaignService.getCampaignStatsById(id);
  }
  @Post('copy')
  @ApiOperation({ summary: 'Copy a campaign (optionally with contacts)' })
  @ApiParam({ name: 'id', type: String, description: 'Campaign ID to copy' })
  @ApiBody({
    schema: {
      type: 'object',
      properties: {
        withContacts: { type: 'boolean', description: 'Copy contacts as well' },
        name: { type: 'string', description: 'Name for the copied campaign' },
      },
      required: ['withContacts'],
    },
  })
  @ApiResponse({ status: 200, description: 'Campaign copied successfully.' })
  @ApiResponse({ status: 404, description: 'Campaign not found.' })
  copyCampaign(
    @Body() body: {camapignId:string; withContacts?: boolean; name?: string },
    @CurrentUser('id') userId: string,
  ) {
    const withContacts = body.withContacts ?? false;
    const name = body.name ?? '';
    return this.campaignService.copyCampaign(body.camapignId, withContacts, name, userId);
  }
}
