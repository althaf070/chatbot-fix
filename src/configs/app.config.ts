// src/config/meta.config.ts
import { registerAs } from '@nestjs/config';

export default registerAs('app', () => ({
    baseUrl: process.env.BACKEND_URL || 'https://api.broadcast.theark.ae',
    omnisellURL:process.env.OMNISELL_BASE_URL || 'https://console.omnisellcrm.com',
    omnisellApiToken:'a458b89befb9f0476b9f82453b1999fc29e6eff5c70364c158b3469b68e2504a',
    orgId: 'TA-4EB1S',
    openApi: process.env.OPENAI_API_KEY,
    aiAutoReply: {
        confidenceThreshold: Number(process.env.AI_CONFIDENCE_THRESHOLD) || 0.8,
        maxContextMessages: 40,
         systemUserId: 'cmg5192ex0001fom27w5dlojg' //production
   // systemUserId: 'cmg4vxjjn0000ugdgm342hgns' 
    }
}));
