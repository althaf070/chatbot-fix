// src/config/auth.config.ts
import { registerAs } from '@nestjs/config';

export default registerAs('jwt', () => ({
  secret: process.env.JWT_SECRET || 'fallback-secret-key-for-development-only',
  expiresIn: process.env.JWT_EXPIRES_IN || '24h',
}));
