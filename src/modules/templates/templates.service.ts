import { BadRequestException, Injectable, InternalServerErrorException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { HttpService } from '@nestjs/axios';
import { lastValueFrom } from 'rxjs';
import { AxiosError } from 'axios';
import { PrismaService } from 'src/prisma/prisma.service';
import { Logger } from '@nestjs/common';
import { CreateTemplateDto } from './dto/create-template.dto';
import { HeaderTypeEnum } from '@prisma/client';
import { FileUploadService } from '../file-upload/file-upload.service';

const allowedTypes = [
  'image/jpeg',
  'image/png',
  'video/mp4',
  'application/pdf'
];

@Injectable()
export class TemplateService {
  private readonly logger = new Logger(TemplateService.name);
  private readonly baseUrl: string;
  private readonly wabaId: string;
  private readonly appId: string;
  private readonly systemToken: string;

  constructor(
    private readonly configService: ConfigService,
    private readonly httpService: HttpService,
    private readonly prisma: PrismaService,
    private readonly fileUploadService: FileUploadService
  ) {
    this.baseUrl = this.configService.getOrThrow<string>('meta.baseUrl');
    this.wabaId = this.configService.getOrThrow<string>('meta.wabaId');
    this.appId = this.configService.getOrThrow<string>('meta.appId');
    this.systemToken = this.configService.getOrThrow<string>('meta.systemToken');
  }

  async createTemplate(dto: CreateTemplateDto, file: Express.Multer.File) {
    this.logger.log('Received DTO:', JSON.stringify(dto, null, 2));
    const url = `${this.baseUrl}/${this.wabaId}/message_templates`;
    const headers = {
      Authorization: `Bearer ${this.systemToken}`,
      'Content-Type': 'application/json'
    };

    try {
      let mediaHandle: string | undefined;
      let localFileUrl: string | undefined;
      if (dto.header_type && dto.header_type !== 'TEXT') {
        const mediaResult = await this.handleMediaUpload(file);
        mediaHandle = mediaResult.data.fileHandle;
        if (!mediaHandle) {
          throw new BadRequestException({
            success: false,
            message: 'Media handle is required but missing'
          });
        }
        // Save to local after Meta upload, only once
        if (file) {
          const localResult = await this.fileUploadService.saveBufferToLocal(
            file,
            'templates'
          );
          localFileUrl = `${this.configService.getOrThrow<string>('app.baseUrl')}${localResult.url}`;
          this.logger.log('localresult', localResult);
        }
      }

      const metaRequestBody = this.buildMetaRequestFromDto(dto, mediaHandle);
      this.logger.log(
        'Meta Request Body:',
        JSON.stringify(metaRequestBody, null, 2)
      );

      this.logger.log(`Sending template request to Meta API:`, {
        templateName: dto.name,
        category: dto.category,
        language: dto.language,
        hasMedia: !!mediaHandle,
        components: metaRequestBody.components.length
      });

      const response$ = this.httpService.post(url, metaRequestBody, {
        headers
      });
      const response = await lastValueFrom(response$);

      this.validateMetaResponse(response.data, dto.name);
      await this.uploadToDatabase(dto, mediaHandle, file, localFileUrl);

      this.logger.log(`Template created successfully: ${dto.name}`);

      return {
        success: true,
        message: 'Template created successfully',
        data: response.data
      };
    } catch (error) {
      const axiosError = error as AxiosError;
      this.logger.error('Failed to create WhatsApp template', {
        error: axiosError.message,
        data: axiosError.response?.data,
        url,
        dto: JSON.stringify(dto, null, 2)
      });
      throw new InternalServerErrorException({
        success: false,
        message: 'Failed to create WhatsApp template',
        error: axiosError.response?.data || axiosError.message
      });
    }
  }

  private async uploadToDatabase(
    dto: CreateTemplateDto,
    mediaHandle?: string,
    file?: Express.Multer.File,
    localFileUrl?: string
  ) {
    try {
      this.logger.log(`Starting database upload for template: ${dto.name}`);
      this.validateTemplateData(dto, mediaHandle, file);

      // Generate example values for storage
      const bodyVariables = (dto.body.match(/{{(\d+)}}/g) || []).map(v => parseInt(v.replace(/{{(\d+)}}/, '$1')));
      const headerVariables = (dto.header_type === HeaderTypeEnum.TEXT && dto.header_text)
        ? (dto.header_text.match(/{{(\d+)}}/g) || []).map(v => parseInt(v.replace(/{{(\d+)}}/, '$1')))
        : [];
      const body_examples = this.generateExampleValues(bodyVariables);
      const header_examples = this.generateExampleValues(headerVariables);

      return await this.prisma.$transaction(async (tx) => {
        const existingTemplate = await tx.template.findUnique({
          where: { name: dto.name },
          include: { media: true }
        });

        if (existingTemplate) {
          throw new BadRequestException({
            success: false,
            message: `Template with name '${dto.name}' already exists`
          });
        }

        const template = await tx.template.create({
          data: {
            name: dto.name,
            category: dto.category,
            language_code: dto.language,
            body: dto.body,
            header_type: dto.header_type as HeaderTypeEnum | undefined,
            header_text: dto.header_text || null,
            footer: dto.footer,
            buttons: dto.buttons
              ? JSON.parse(JSON.stringify(dto.buttons))
              : null,
            bodyExample: body_examples ? JSON.parse(JSON.stringify(body_examples)) : null,
            headerExample: header_examples ? JSON.parse(JSON.stringify(header_examples)) : null,
            status: 'pending'
          }
        });

        if (mediaHandle) {
          const mediaData = {
            template_name: dto.name,
            file_name: file?.originalname || 'uploaded_media',
            mime_type: file?.mimetype || 'unknown',
            size: file?.size || 0,
            file_url:
              localFileUrl ||
              (file
                ? `${this.configService.getOrThrow<string>('app.baseUrl')}/uploads/${file.filename || `template-${Date.now()}`}`
                : 'not saved'),
            media_handle: mediaHandle
          };

          const media = await tx.templateMedia.create({ data: mediaData });
          await tx.template.update({
            where: { id: template.id },
            data: { media_id: media.id }
          });

          const completeTemplate = await tx.template.findUnique({
            where: { id: template.id },
            include: { media: true }
          });

          this.logger.log(
            `Template '${dto.name}' successfully saved to database with ID: ${template.id}`
          );
          this.logger.log(
            `Media associated with template '${dto.name}' saved successfully`
          );
          return completeTemplate;
        }

        this.logger.log(
          `Template '${dto.name}' successfully saved to database with ID: ${template.id}`
        );
        return template;
      });
    } catch (error) {
      this.logger.error(`Failed to upload template '${dto.name}' to database`, {
        error: error.message,
        stack: error.stack,
        dto: {
          name: dto.name,
          category: dto.category,
          language: dto.language,
          hasMedia: !!mediaHandle
        }
      });

      if (error instanceof BadRequestException) {
        throw error;
      }
      if (error.code === 'P2002') {
        throw new BadRequestException({
          success: false,
          message: 'Template with this name already exists'
        });
      }
      if (error.code === 'P2003') {
        throw new BadRequestException({
          success: false,
          message: 'Invalid foreign key reference'
        });
      }
      throw new InternalServerErrorException({
        success: false,
        message: 'Failed to save template to database',
        error: 'Database operation failed'
      });
    }
  }

  private generateExampleValues(variables: number[]): Record<string, string> | null {
    if (variables.length === 0) return null;
    const examples: Record<string, string> = {};
    variables.forEach(v => {
      if (v === 1) examples[v.toString()] = 'John Doe';
      else if (v === 2) examples[v.toString()] = 'john.doe@example.com';
      else if (v === 3) examples[v.toString()] = '+1234567890';
    });
    return examples;
  }

  private validateTemplateData(
    dto: CreateTemplateDto,
    mediaHandle?: string,
    file?: Express.Multer.File
  ) {
    if (!dto.name || !dto.category || !dto.language || !dto.body) {
      throw new BadRequestException({
        success: false,
        message: 'Missing required template fields',
        errors: {
          name: !dto.name ? 'Template name is required' : undefined,
          category: !dto.category ? 'Template category is required' : undefined,
          body: !dto.body ? 'Template body is required' : undefined
        }
      });
    }

    if (!/^[a-z0-9_]+$/.test(dto.name)) {
      throw new BadRequestException({
        success: false,
        message:
          'Template name must contain only lowercase letters, numbers, and underscores'
      });
    }

    const validCategories = ['MARKETING', 'UTILITY'];
    if (!validCategories.includes(dto.category)) {
      throw new BadRequestException({
        success: false,
        message: `Invalid category. Must be one of: ${validCategories.join(', ')}`
      });
    }

    if (dto.body.trim().length === 0) {
      throw new BadRequestException({
        success: false,
        message: 'Template body cannot be empty'
      });
    }
    if (dto.body.length > 1024) {
      throw new BadRequestException({
        success: false,
        message: 'Template body cannot exceed 1024 characters'
      });
    }

    if (dto.header_text && dto.header_text.length > 60) {
      throw new BadRequestException({
        success: false,
        message: 'Header text cannot exceed 60 characters'
      });
    }

    if (dto.footer && dto.footer.length > 60) {
      throw new BadRequestException({
        success: false,
        message: 'Footer text cannot exceed 60 characters'
      });
    }

    if (dto.header_type && dto.header_type !== 'TEXT' && !mediaHandle) {
      throw new BadRequestException({
        success: false,
        message: `Media handle is required for header type: ${dto.header_type}`
      });
    }

    if (mediaHandle && (!dto.header_type || dto.header_type === 'TEXT')) {
      this.logger.warn(
        `Media handle provided but header type is TEXT or undefined for template: ${dto.name}`
      );
    }

    // Validate variable format in body
    const bodyVariables = (dto.body.match(/{{(\d+)}}/g) || []).map(v => parseInt(v.replace(/{{(\d+)}}/, '$1')));
    if (bodyVariables.length > 0) {
      const maxVar = Math.max(...bodyVariables);
      if (maxVar > 3) {
        throw new BadRequestException({
          success: false,
          message: 'Maximum of 3 variables allowed in body ({{1}}, {{2}}, {{3}})',
        });
      }
      if (!bodyVariables.every((v, i) => v === i + 1)) {
        throw new BadRequestException({
          success: false,
          message: 'Body variables must be sequential starting from {{1}}',
        });
      }
    }

    // Validate variable format in header_text
    if (dto.header_type === HeaderTypeEnum.TEXT && dto.header_text) {
      const headerVariables = (dto.header_text.match(/{{(\d+)}}/g) || []).map(v => parseInt(v.replace(/{{(\d+)}}/, '$1')));
      if (headerVariables.length > 0) {
        const maxVar = Math.max(...headerVariables);
        if (maxVar > 3) {
          throw new BadRequestException({
            success: false,
            message: 'Maximum of 3 variables allowed in header ({{1}}, {{2}}, {{3}})',
          });
        }
        if (!headerVariables.every((v, i) => v === i + 1)) {
          throw new BadRequestException({
            success: false,
            message: 'Header variables must be sequential starting from {{1}}',
          });
        }
      }
    }

    // Validate URL button variables
    if (dto.buttons) {
      dto.buttons.forEach((button, index) => {
        if (button.type === 'URL' && button.url?.includes('{{')) {
          const urlVariables = (button.url.match(/{{(\d+)}}/g) || []).map(v => parseInt(v.replace(/{{(\d+)}}/, '$1')));
          if (urlVariables.length > 0) {
            const maxVar = Math.max(...urlVariables);
            if (maxVar > 3) {
              throw new BadRequestException({
                success: false,
                message: `Maximum of 3 variables allowed in URL button at index ${index} ({{1}}, {{2}}, {{3}})`,
              });
            }
            if (!urlVariables.every((v, i) => v === i + 1)) {
              throw new BadRequestException({
                success: false,
                message: `URL button variables at index ${index} must be sequential starting from {{1}}`,
              });
            }
          }
        }
      });
    }
  }

  private validateMetaResponse(responseData: any, templateName: string) {
    if (!responseData) {
      throw new BadRequestException({
        success: false,
        message: 'Empty response from Meta API'
      });
    }
    if (responseData.error) {
      this.logger.error(`Meta API error for template ${templateName}:`, {
        error: responseData.error,
        templateName
      });
      throw new BadRequestException({
        success: false,
        message: `Meta API error: ${responseData.error.message || 'Unknown error'}`,
        error: responseData.error
      });
    }
    if (!responseData.id) {
      this.logger.warn(
        `Meta API response missing template ID for ${templateName}:`,
        responseData
      );
    }
    this.logger.log(
      `Meta API response validated successfully for template: ${templateName}`
    );
  }

  private handleMediaUpload = async (file?: Express.Multer.File) => {
    this.logger.log('On media upload');
    this.logger.log('file', file);
    if (!file) {
      return {
        success: true,
        message: 'No file provided, skipping media upload',
        data: {}
      };
    }
    
    if (!allowedTypes.includes(file.mimetype)) {
      throw new BadRequestException({
        success: false,
        message:
          'Unsupported file type. Use JPEG/PNG for images, MP4 for videos, or PDF for documents'
      });
    }
    try {
      const createSessionUrl = `${this.baseUrl}/${this.appId}/uploads`;
      const sessionResponse$ = this.httpService.post(
        createSessionUrl,
        {
          file_length: file.size,
          file_type: file.mimetype,
          file_name: file.originalname
        },
        {
          headers: {
            Authorization: `Bearer ${this.systemToken}`,
            'Content-Type': 'application/json'
          }
        }
      );
      const sessionResponse = await lastValueFrom(sessionResponse$);

      const uploadSessionId = sessionResponse.data?.id;

      if (!uploadSessionId) {
        throw new Error('Failed to get upload session ID');
      }

      const uploadBinaryUrl = `${this.baseUrl}/${uploadSessionId}`;
      const binaryResponse$ = this.httpService.post(
        uploadBinaryUrl,
        file.buffer,
        {
          headers: {
            Authorization: `OAuth ${this.systemToken}`,
            file_offset: 0,
            'Content-Type': file.mimetype
          }
        }
      );
      const binaryResponse = await lastValueFrom(binaryResponse$);
      const fileHandle = binaryResponse.data?.h;

      if (!fileHandle) {
        throw new Error('No file handle returned from Meta');
      }

      this.logger.log(`Image uploaded successfully for template:`);
      return {
        success: true,
        message: 'Media uploaded and handle retrieved successfully',
        data: { fileHandle }
      };
    } catch (error) {
      const axiosError = error as AxiosError;
      this.logger.error('Failed to upload template media', {
        error: axiosError.message,
        data: axiosError.response?.data
      });
      throw new InternalServerErrorException({
        success: false,
        message: 'Failed to upload template media',
        error: axiosError.response?.data || axiosError.message
      });
    }
  };

  private buildMetaRequestFromDto(
    dto: CreateTemplateDto,
    mediaHandle?: string
  ) {
    const components: any[] = [];

    // Generate example values for variables
    const bodyVariables = (dto.body.match(/{{(\d+)}}/g) || []).map(v => parseInt(v.replace(/{{(\d+)}}/, '$1')));
    const headerVariables = (dto.header_type === HeaderTypeEnum.TEXT && dto.header_text)
      ? (dto.header_text.match(/{{(\d+)}}/g) || []).map(v => parseInt(v.replace(/{{(\d+)}}/, '$1')))
      : [];
    const bodyExamples = this.generateExampleValues(bodyVariables);
    const headerExamples = this.generateExampleValues(headerVariables);

    if (dto.header_type) {
      if (dto.header_type === HeaderTypeEnum.TEXT) {
        if (!dto.header_text) {
          throw new BadRequestException({
            success: false,
            message: 'Header text is required for TEXT header type',
          });
        }
        const headerComponent:any = {
          type: 'HEADER',
          format: 'TEXT',
          text: dto.header_text,
        };
        if (headerExamples) {
          headerComponent.example = { header_text: Object.values(headerExamples) };
        }
        components.push(headerComponent);
      } else {
        if (!mediaHandle) {
          throw new BadRequestException({
            success: false,
            message: `Media handle is required for header type: ${dto.header_type}`,
          });
        }
        components.push({
          type: 'HEADER',
          format: dto.header_type,
          example: { header_handle: [mediaHandle] },
        });
      }
    }

    const bodyComponent:any = { type: 'BODY', text: dto.body };
    if (bodyExamples) {
      bodyComponent.example = { body_text: [Object.values(bodyExamples)] };
    }
    components.push(bodyComponent);

    if (dto.footer) {
      components.push({ type: 'FOOTER', text: dto.footer });
    }

    if (dto.buttons && dto.buttons.length > 0) {
      const buttons = dto.buttons.map(button => {
        if (button.type === 'URL' && button.url?.includes('{{')) {
          const urlVariables = (button.url.match(/{{(\d+)}}/g) || []).map(v => parseInt(v.replace(/{{(\d+)}}/, '$1')));
          const urlExamples = this.generateExampleValues(urlVariables);
          return {
            type: button.type,
            text: button.text,
            url: button.url,
            example: urlExamples ? [button.url.replace(/{{[1-3]}}/, v => urlExamples[v.replace(/{{(\d+)}}/, '$1')])] : undefined,
          };
        }
        return button;
      });
      components.push({ type: 'BUTTONS', buttons });
    }

    return {
      name: dto.name,
      category: dto.category,
      language: dto.language,
      components
    };
  }
    async updateTemplateStatus(
    templateName: string,
    status: 'approved' | 'rejected',
    metaId?: string
  ) {
    try {
      this.logger.log(`Updating template status: ${templateName} -> ${status}`);
      const updatedTemplate = await this.prisma.template.update({
        where: { name: templateName },
        data: { status, meta_id: metaId, updated_at: new Date() },
        include: { media: true }
      });
      this.logger.log(`Template status updated successfully: ${templateName}`);
      return {
        success: true,
        message: `Template status updated to ${status}`,
        data: updatedTemplate
      };
    } catch (error) {
      this.logger.error(
        `Failed to update template status for ${templateName}`,
        { error: error.message, status, metaId }
      );
      throw new InternalServerErrorException({
        success: false,
        message: 'Failed to update template status',
        error: error.message
      });
    }
  }

  async getTemplateByName(name: string) {
    try {
      const template = await this.prisma.template.findUnique({
        where: { name },
        include: { media: true }
      });
      if (!template) {
        throw new BadRequestException({
          success: false,
          message: `Template with name '${name}' not found`
        });
      }
      return {
        success: true,
        message: 'Template retrieved successfully',
        data: template
      };
    } catch (error) {
      if (error instanceof BadRequestException) {
        throw error;
      }
      this.logger.error(`Failed to retrieve template: ${name}`, {
        error: error.message
      });
      throw new InternalServerErrorException({
        success: false,
        message: 'Failed to retrieve template',
        error: error.message
      });
    }
  }

  async getTemplatesFromMeta(status?: string) {
    let url = `${this.baseUrl}/${this.wabaId}/message_templates`;
    
    if (status && status.toLowerCase() !== "all") {
      url += `?status=${status.toUpperCase()}`;
    }
  
    const headers = {
      Authorization: `Bearer ${this.systemToken}`,
      'Content-Type': 'application/json',
    };
  
    try {
      const response$ = this.httpService.get(url, { headers });
      const response = await lastValueFrom(response$);
  
      return {
        success: true,
        message: `Templates${status ? ` with status ${status}` : ''} fetched successfully`,
        data: response.data?.data || [],
      };
    } catch (error) {
      const axiosError = error as AxiosError;
      this.logger.error('Failed to fetch WhatsApp templates', {
        error: axiosError.message,
        data: axiosError.response?.data,
        url,
      });
      throw new InternalServerErrorException({
        success: false,
        message: 'Failed to fetch WhatsApp templates',
        error: axiosError.response?.data || axiosError.message,
      });
    }
  }
  

  async deleteTemplate(name: string) {
    if (!name) {
      throw new Error('Template name is required');
    }

    const template = await this.prisma.template.findUnique({
      where: { name }
    });

    if (template) {
      await Promise.all([
        this.prisma.templateMedia.deleteMany({
          where: { template_name: name }
        }),
        this.prisma.template.delete({
          where: { name }
        })
      ]);
    }

    const url = `${this.baseUrl}/${this.wabaId}/message_templates?name=${name}`;
    const headers = {
      Authorization: `Bearer ${this.systemToken}`,
      'Content-Type': 'application/json'
    };
    const response$ = this.httpService.delete(url, { headers });
    const response = await lastValueFrom(response$);
    return response.data?.data ?? response.data;
  }
}