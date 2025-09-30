// src/config/meta.config.ts
import { registerAs } from '@nestjs/config';

export default registerAs('meta', () => ({
  baseUrl: process.env.WP_BASE_URL,
  systemToken: process.env.WP_SYSTEM_TOKEN,
  phoneId: process.env.WP_PHONE_ID,
  wabaId: process.env.WABA_ID,
  appId: process.env.WP_APP_ID,
}));
