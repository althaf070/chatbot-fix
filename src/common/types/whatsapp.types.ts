export interface WhatsAppTemplate {
    name: string;
    components?: Array<{
      type: string;
      text?: string;
      format?: string;
      [key: string]: any;
    }>;
    language?: { code: string };
    [key: string]: any;
  }
  
  export interface BackgroundJob {
    campaignId: string;
    userId: string;
    status: 'pending' | 'processing' | 'completed' | 'failed';
    createdAt: number;
    progress?: {
      total: number;
      processed: number;
      succeeded: number;
      failed: number;
    };
  }