import { Injectable, Logger } from '@nestjs/common';
import { diskStorage } from 'multer';
import * as path from 'path';
import * as fs from 'fs/promises';
import { existsSync } from 'fs';

const IMAGE_MIME_TYPES = [
  'image/jpeg',
  'image/png',
  'image/gif',
  'image/webp',
  'image/bmp',
  'image/svg+xml'
];

interface MulterOptionsInput {
  folder?: string;
  maxSizeMB?: number;
  keepOriginalName?: boolean;
  allowedMimeTypes?: string[];
}

@Injectable()
export class FileUploadService {
  private readonly logger = new Logger(FileUploadService.name);

  /**
   * Ensure that a folder exists, if not create it
   */
  private async ensureFolderExists(folderPath: string) {
    try {
      if (!existsSync(folderPath)) {
        await fs.mkdir(folderPath, { recursive: true });
        this.logger.log(`📂 Created missing folder: ${folderPath}`);
      }
    } catch (error) {
      this.logger.error(`❌ Failed to create folder: ${folderPath}`, error.stack);
      throw error;
    }
  }

  /**
   * Multer configuration
   */
  getMulterOptions(options: MulterOptionsInput = {}) {
    const {
      folder,
      maxSizeMB = 5,
      keepOriginalName = false,
      allowedMimeTypes = IMAGE_MIME_TYPES
    } = options;

    const uploadFolder = folder ? path.join('uploads', folder) : 'uploads';
    const fullPath = path.join(process.cwd(), uploadFolder);

    // Ensure folder exists before returning config
    this.ensureFolderExists(fullPath);

    return {
      storage: diskStorage({
        destination: (req, file, cb) => cb(null, fullPath),
        filename: (req, file, cb) => {
          const ext = path.extname(file.originalname);
          const name = keepOriginalName
            ? file.originalname.replace(/\s+/g, '_').toLowerCase()
            : `${file.fieldname}-${Date.now()}${ext}`;
          cb(null, name);
        }
      }),
      fileFilter: (req, file, cb) => {
        if (!allowedMimeTypes.includes(file.mimetype)) {
          return cb(new Error(`File type ${file.mimetype} not allowed`), false);
        }
        cb(null, true);
      },
      limits: {
        fileSize: maxSizeMB * 1024 * 1024
      }
    };
  }

  /**
   * Convert filename to relative URL path
   */
  getRelativePath(filename: string, folder?: string): string {
    return path.join('/uploads', folder ?? '', filename).replace(/\\/g, '/');
  }

  /**
   * Delete a single file
   */
  async deleteFile(filename: string, folder?: string): Promise<void> {
    const uploadFolder = folder ? path.join('uploads', folder) : 'uploads';
    const fullPath = path.join(process.cwd(), uploadFolder, filename);

    if (!existsSync(fullPath)) {
      this.logger.warn(`⚠ File not found: ${fullPath}`);
      return;
    }

    try {
      await fs.unlink(fullPath);
      this.logger.log(`🗑 Deleted file: ${fullPath}`);
    } catch (error) {
      this.logger.error(`❌ Failed to delete file: ${filename}`, error.stack);
      throw error;
    }
  }

  /**
   * Delete multiple files
   */
  async deleteFiles(filenames: string[], folder?: string): Promise<void> {
    await Promise.all(filenames.map(file => this.deleteFile(file, folder)));
  }

  /**
   * Get absolute path for a file
   */
  getFullPath(filename: string, folder?: string): string {
    const uploadFolder = folder ? path.join('uploads', folder) : 'uploads';
    return path.join(process.cwd(), uploadFolder, filename);
  }

  /**
   * Save an uploaded buffer file to disk
   */
  async saveBufferToLocal(
    file: Express.Multer.File,
    folder: string = 'templates'
  ): Promise<{ url: string; filename: string }> {
    const uploadFolder = path.join('uploads', folder);
    const fullPath = path.join(process.cwd(), uploadFolder);

    await this.ensureFolderExists(fullPath);

    const ext = path.extname(file.originalname);
    const baseName = path.basename(file.originalname, ext)
      .replace(/\s+/g, '_')
      .toLowerCase();
    const uniqueName = `${baseName}-${Date.now()}${ext}`;
    const filePath = path.join(fullPath, uniqueName);

    await fs.writeFile(filePath, file.buffer);

    this.logger.log(`💾 Saved file: ${filePath}`);
    return { url: this.getRelativePath(uniqueName, folder), filename: uniqueName };
  }
}
