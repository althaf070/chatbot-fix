import {
  Controller,
  Get,
  Post,
  Body,
  UploadedFile,
  UseInterceptors,
  BadRequestException,
  UsePipes,
  ValidationPipe,
  Query,
  Param,
  Delete,
} from '@nestjs/common';
import { ApiTags, ApiOperation, ApiResponse, ApiConsumes, ApiParam } from '@nestjs/swagger';
import { FileInterceptor } from '@nestjs/platform-express';
import { CreateTemplateDto } from './dto/create-template.dto';
import { Public } from 'src/common/decoraters/public.decorater';
import { AuthProtected } from 'src/common/decoraters/auth-protected.decorater';
import { TemplateService } from './templates.service';

@ApiTags('templates')
@Controller('templates')
@AuthProtected()
export class TemplatesController {
  constructor(private readonly templatesService: TemplateService) {}

  @Public()
  @Post()
  @UseInterceptors(FileInterceptor('file'))
  @UsePipes(new ValidationPipe({ transform: true }))
  @ApiOperation({ summary: 'Create a new template' })
  @ApiConsumes('multipart/form-data')
  @ApiResponse({ status: 201, description: 'Template created successfully' })
  @ApiResponse({ status: 400, description: 'Bad request' })
  async create(
    @Body('template') template: string,
    @UploadedFile() file: Express.Multer.File,
  ) {
    try {
      // Parse the template JSON string into CreateTemplateDto
      const templateData: CreateTemplateDto = JSON.parse(template);
      // Validate the parsed data
      const validatedDto = new CreateTemplateDto();
      Object.assign(validatedDto, templateData);
      return await this.templatesService.createTemplate(validatedDto, file);
    } catch (error) {
      throw new BadRequestException({
        success: false,
        message: 'Invalid template data',
        error: error.message,
      });
    }
  }

  @Get('meta')
  @ApiOperation({ 
    summary: 'Get WhatsApp templates from Meta',
    description: 'Fetches WhatsApp message templates from Meta (Facebook) for the connected WABA. Optionally filter by status (e.g., APPROVED, REJECTED, IN_REVIEW, PAUSED, or ALL).'
  })
  @ApiResponse({ 
    status: 200, 
    description: 'Templates fetched successfully. Returns an array of template objects from Meta.' 
  })
  @ApiResponse({ 
    status: 500, 
    description: 'Failed to fetch WhatsApp templates from Meta.' 
  })
  async findAll(@Query('status') status?: string) {
    const queryStatus = status ?? 'all';
    return await this.templatesService.getTemplatesFromMeta(queryStatus);
  }
  @Delete(':name')
  @ApiOperation({ summary: 'Delete a template from Meta by name' })
  @ApiParam({ name: 'name', description: 'The name of the template to delete' })
  @ApiResponse({ status: 200, description: 'Template deleted successfully' })
  @ApiResponse({ status: 404, description: 'Template not found' })
  @ApiResponse({ status: 500, description: 'Failed to delete template' })
  async delete(@Param('name') name: string) {
    try {
      const result = await this.templatesService.deleteTemplate(name);
      return {
        success: true,
        message: `Template '${name}' deleted successfully`,
        data: result,
      };
    } catch (error) {
      throw new BadRequestException({
        success: false,
        message: `Failed to delete template '${name}'`,
        error: error.message,
      });
    }
  }
}