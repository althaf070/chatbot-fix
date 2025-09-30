import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import * as request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from './../src/app.module';

describe('AppController (e2e)', () => {
  let app: INestApplication<App>;

  beforeEach(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    await app.init();
  });

  it('/ (GET)', () => {
    return request(app.getHttpServer())
      .get('/')
      .expect(200)
      .expect('Hello World!');
  });
});
  // async uploadTemplateImage(file: Express.Multer.File, templateName: string) {
  //   if (!file || !templateName) {
  //     throw new BadRequestException('File and template name are required');
  //   }

  //   // Configure upload options
  //   const uploadOptions = {
  //     folder: 'templates',
  //     maxSizeMB: 10,
  //     keepOriginalName: false,
  //     allowedMimeTypes: ['image/jpeg', 'image/png', 'video/mp4', 'application/pdf'],
  //   };

  //   // Validate file against our requirements
  //   const multerOptions = this.fileUploadService.getMulterOptions(uploadOptions);

  //   try {
  //     // First validate the file
  //     const fileFilter = multerOptions.fileFilter;
  //     await new Promise((resolve, reject) => {
  //       fileFilter(null, file, (err: Error, accept: boolean) => {
  //         if (err || !accept) {
  //           reject(new BadRequestException(err?.message || 'Invalid file type'));
  //         } else {
  //           resolve(true);
  //         }
  //       });
  //     });

  //     // Ensure file size is within limits
  //     if (file.size > uploadOptions.maxSizeMB * 1024 * 1024) {
  //       throw new BadRequestException(`File size exceeds ${uploadOptions.maxSizeMB}MB limit`);
  //     }

  //     // Step 1: Upload Session
  //     const sessionRes = await lastValueFrom(
  //       this.httpService.post(
  //         `${this.baseUrl}/${this.wabaId}/uploads`,
  //         {
  //           file_length: file.size,
  //           file_type: file.mimetype,
  //           file_name: file.originalname,
  //         },
  //         {
  //           headers: {
  //             Authorization: `Bearer ${this.systemToken}`,
  //             'Content-Type': 'application/json',
  //           },
  //         },
  //       ),
  //     ).catch(async (error) => {
  //       await this.fileUploadService.deleteFile(file.filename, 'templates');
  //       throw error;
  //     });

  //     const uploadSessionId = sessionRes.data?.id;
  //     if (!uploadSessionId) {
  //       await this.fileUploadService.deleteFile(file.filename, 'templates');
  //       throw new Error('Upload session ID not returned');
  //     }

  //     // Step 2: Upload Binary Data
  //     const binaryRes = await lastValueFrom(
  //       this.httpService.post(
  //         `${this.baseUrl}/${uploadSessionId}`,
  //         file.buffer,
  //         {
  //           headers: {
  //             Authorization: `OAuth ${this.systemToken}`,
  //             file_offset: 0,
  //             'Content-Type': file.mimetype,
  //           },
  //         },
  //       ),
  //     ).catch(async (error) => {
  //       await this.fileUploadService.deleteFile(file.filename, 'templates');
  //       throw error;
  //     });

  //     const fileHandle = binaryRes.data?.h;
  //     if (!fileHandle) {
  //       await this.fileUploadService.deleteFile(file.filename, 'templates');
  //       throw new Error('No file handle returned from Meta');
  //     }

  //     const filePath = this.fileUploadService.getRelativePath(
  //       file.filename,
  //       'templates'
  //     );

  //     // Save to database
  //     const savedMedia = await this.prisma.templateMedia.create({
  //       data: {
  //         template_name: templateName,
  //         file_name: file.originalname,
  //         mime_type: file.mimetype,
  //         size: file.size,
  //         media_handle: fileHandle,
  //         file_url: `${this.configService.getOrThrow('app.baseUrl')}${filePath}`,
  //       },
  //     });

  //     await this.prisma.template.update({
  //       where: { name: templateName },
  //       data: { media_id: savedMedia.id },
  //     });

  //     this.logger.log(`✅ Media uploaded for template: ${templateName}`);

  //     return {
  //       success: true,
  //       message: 'Media uploaded and linked to template successfully',
  //       data: {
  //         media_handle: fileHandle,
  //         media_id: savedMedia.id,
  //         file_url: savedMedia.file_url,
  //         hash: fileHandle,
  //       },
  //     };
  //   } catch (error) {
  //     // Handle specific error cases
  //     if (error instanceof BadRequestException) {
  //       throw error; // Already properly formatted
  //     }

  //     const axiosError = error as AxiosError;
  //     this.logger.error('❌ Failed to upload template media', {
  //       error: axiosError.message,
  //       data: axiosError.response?.data,
  //       templateName,
  //     });

  //     throw new InternalServerErrorException({
  //       success: false,
  //       message: 'Failed to upload template media',
  //       error: axiosError.response?.data || axiosError.message,
  //     });
  //   }
  // }
