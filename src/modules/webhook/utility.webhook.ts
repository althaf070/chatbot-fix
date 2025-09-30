import axios from 'axios';
import * as fs from 'fs';
import * as path from 'path';
import * as mime from 'mime-types';
import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

@Injectable()
export class WebhookUtility {
  private readonly logger = new Logger(WebhookUtility.name);
  private readonly baseUrl: string;
  private readonly accessToken: string;
  private readonly uploadsFolder: string;
  private readonly serverBaseUrl: string;

  constructor(private readonly configService: ConfigService) {
    this.baseUrl = this.configService.get<string>('meta.baseUrl') as string;
    this.accessToken = this.configService.get<string>('meta.systemToken') as string;
    this.serverBaseUrl = 'https://api.broadcast.theark.ae'
    
    this.uploadsFolder = path.join(process.cwd(), 'uploads', 'messages');
  }

  async getMediaUrl(mid: string): Promise<string> {
    try {
      const res = await axios.get(`${this.baseUrl}/${mid}`, {
        headers: { Authorization: `Bearer ${this.accessToken}` },
        timeout: 5000,
      });

      if (!res.data || !res.data.url) {
        throw new Error('No media URL received.');
      }
      return res.data.url;
    } catch (error: any) {
      this.logger?.error?.(`Error getting media URL: ${error?.message}`);
      throw new Error('Failed to retrieve media URL.');
    }
  }

  async downloadMedia(mid: string): Promise<string> {
    try {
      const mediaUrl = await this.getMediaUrl(mid);
      if (!mediaUrl) throw new Error('No media URL received.');

      if (!fs.existsSync(this.uploadsFolder)) {
        fs.mkdirSync(this.uploadsFolder, { recursive: true });
      }

      const response = await axios.get(mediaUrl, {
        headers: { Authorization: `Bearer ${this.accessToken}` },
        responseType: 'stream',
        timeout: 10000,
      });

      // Get extension from Content-Type header using mime-types
      const contentType = response.headers['content-type'];
      const extension = mime.extension(contentType) || 'bin';

      const fileName = `downloaded_${Date.now()}.${extension}`;
      const filePath = path.join(this.uploadsFolder, fileName);

      await new Promise<void>((resolve, reject) => {
        const writer = fs.createWriteStream(filePath);
        response.data.pipe(writer);

        writer.on('finish', () => {
          this.logger?.log?.(`✅ Media downloaded and stored at ${filePath}`);
          resolve();
        });

        writer.on('error', (err: any) => {
          this.logger?.error?.('Download write error:', err);
          reject(err);
        });
      });

      const publicUrl = `${this.serverBaseUrl}/uploads/messages/${fileName}`;
      return publicUrl;
    } catch (error: any) {
      this.logger?.error?.(`Download media error: ${error?.message}`);
      throw error;
    }
  }
}