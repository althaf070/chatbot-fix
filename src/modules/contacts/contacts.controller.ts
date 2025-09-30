import { Controller, Get, Post, Body, Patch, Param, Delete, Query, UploadedFile, UseInterceptors } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiResponse, ApiBody, ApiParam, ApiQuery, ApiConsumes } from '@nestjs/swagger';
import { ContactsService } from './contacts.service';
import { CreateContactDto } from './dto/create-contact.dto';
import { UpdateContactDto } from './dto/update-contact.dto';
import { FileInterceptor } from '@nestjs/platform-express';

@ApiTags('contacts')
@Controller('contacts')
export class ContactsController {
  constructor(private readonly contactsService: ContactsService) {}

  @Post()
  @ApiOperation({ summary: 'Create a new contact' })
  @ApiBody({ type: CreateContactDto })
  @ApiResponse({ status: 201, description: 'Contact created successfully' })
  @ApiResponse({ status: 400, description: 'Bad request' })
  @ApiResponse({ status: 409, description: 'Contact with this phone number already exists' })
  create(@Body() createContactDto: CreateContactDto) {
    return this.contactsService.create(createContactDto);
  }


  @Get()
  @ApiOperation({ summary: 'Get all contacts' })
  @ApiResponse({
    status: 200,
    description: 'List of contacts returned successfully',
  })
  @ApiQuery({ name: 'search', required: false, type: String, description: 'Search keyword for contact based on name email,phone number and email' })
  @ApiQuery({ name: 'labels', required: false, type: [String], description: 'Filter by label IDs (comma separated or repeated)' })
  @ApiQuery({ name: 'page', required: false, type: Number, description: 'Page number for pagination', example: 1 })
  @ApiQuery({ name: 'limit', required: false, type: Number, description: 'Number of items per page', example: 20 })
  async findAll(
    @Query('search') search?: string,
    @Query('labels') labels?: string | string[],
    @Query('page') page: string = '1',
    @Query('limit') limit: string = '20'
  ) {
    let labelArray: string[] | undefined;
    if (typeof labels === 'string') {
      labelArray = labels.split(',').map(l => l.trim()).filter(Boolean);
    } else if (Array.isArray(labels)) {
      labelArray = labels.flatMap(l => l.split(',').map(s => s.trim()).filter(Boolean));
    }
    const pageNum = Number(page) || 1;
    const limitNum = Number(limit) || 20;
    return this.contactsService.findAll(search, labelArray, pageNum, limitNum);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get a contact by ID' })
  @ApiParam({ name: 'id', description: 'Contact ID' })
  @ApiResponse({ status: 200, description: 'Contact found successfully' })
  @ApiResponse({ status: 404, description: 'Contact not found' })
  findOne(@Param('id') id: string) {
    return this.contactsService.findOne(id);
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Update a contact by ID' })
  @ApiParam({ name: 'id', description: 'Contact ID' })
  @ApiBody({ type: UpdateContactDto })
  @ApiResponse({ status: 200, description: 'Contact updated successfully' })
  @ApiResponse({ status: 400, description: 'Bad request' })
  @ApiResponse({ status: 404, description: 'Contact not found' })
  @ApiResponse({ status: 409, description: 'Contact with this phone number already exists' })
  update(@Param('id') id: string, @Body() updateContactDto: UpdateContactDto) {
    return this.contactsService.update(id, updateContactDto);
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Delete a contact by ID' })
  @ApiParam({ name: 'id', description: 'Contact ID' })
  @ApiResponse({ status: 200, description: 'Contact deleted successfully' })
  @ApiResponse({ status: 404, description: 'Contact not found' })
  remove(@Param('id') id: string) {
    return this.contactsService.remove(id);
  }
  // Label assignment endpoints for contacts

  @Post('labels')
  @ApiOperation({ summary: 'Assign a label to a contact' })
  @ApiBody({
    schema: {
      type: 'object',
      properties: {
        contactId: { type: 'string', description: 'Contact ID' },
        labelId: { type: 'string', description: 'Label ID' },
      },
      required: ['contactId', 'labelId'],
    },
    description: 'Provide contactId and labelId in the request body',
  })
  @ApiResponse({ status: 201, description: 'Label assigned to contact successfully' })
  @ApiResponse({ status: 404, description: 'Contact or label not found' })
  @ApiResponse({ status: 409, description: 'Label already assigned to this contact' })
  async addLabel(
    @Body('contactId') contactId: string,
    @Body('labelId') labelId: string,
  ) {
    return this.contactsService.addLabel(contactId, labelId);
  }

  @Delete('labels')
  @ApiOperation({ summary: 'Remove a label from a contact' })
  @ApiBody({
    schema: {
      type: 'object',
      properties: {
        contactId: { type: 'string', description: 'Contact ID' },
        labelId: { type: 'string', description: 'Label ID' },
      },
      required: ['contactId', 'labelId'],
    },
    description: 'Provide contactId and labelId in the request body',
  })
  @ApiResponse({ status: 200, description: 'Label removed from contact successfully' })
  @ApiResponse({ status: 404, description: 'Contact or label not found' })
  async removeLabel(
    @Body('contactId') contactId: string,
    @Body('labelId') labelId: string,
  ) {
    return this.contactsService.removeLabel(contactId, labelId);
  }
  @Post('import-sheet')
  @ApiOperation({ summary: 'Import contacts from Excel sheet' })
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      properties: {
        campaignId: {
          type: 'string',
          description: 'Campaign ID to associate imported contacts with',
        },
        file: {
          type: 'string',
          format: 'binary',
          description: 'Excel file (.xlsx) containing contacts',
        },
        labelIds: {
          type: 'string',
          description: 'Comma separated label IDs to assign to imported contacts (optional)',
        },
      },
      required: ['campaignId', 'file'],
    },
    description: 'Upload an Excel file with contacts to import. Provide campaignId as a field. Optionally, provide labelIds as a comma separated string.',
  })
  @ApiResponse({ status: 201, description: 'Contacts imported successfully' })
  @ApiResponse({ status: 400, description: 'No file uploaded or invalid data' })
  @UseInterceptors(FileInterceptor('file'))
  async importFromSheet(
    @Body('campaignId') campaignId: string,
    @UploadedFile() file: Express.Multer.File,
    @Body('labelIds') labelIds?: string,
    @Body('countryCode') countryCode?: string,
  ) {
    console.log("co", countryCode);
    
    return this.contactsService.importFromSheet(
      campaignId,
      file,
      countryCode ? +countryCode : undefined,
      labelIds
    );
  }
  @Get('latest-imported/:campaignId')
  @ApiOperation({ summary: 'Get latest imported contacts for a campaign' })
  @ApiParam({
    name: 'campaignId',
    type: 'string',
    description: 'The ID of the campaign to fetch latest imported contacts for',
    required: true,
  })
  @ApiResponse({
    status: 200,
    description: 'Array of the most recently imported contacts for the campaign',
    schema: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string', description: 'Contact ID' },
          name: { type: 'string', description: 'Contact name' },
          phoneNumber: { type: 'string', description: 'Contact phone number' },
        },
      },
    },
  })
  @ApiResponse({ status: 404, description: 'No campaign found with this id' })
  async getLatestImportedContacts(@Param('campaignId') campaignId: string) {
    
    return this.contactsService.getLatestImportedContacts(campaignId);
  }
}
