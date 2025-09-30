import {
  createParamDecorator,
  ExecutionContext,
} from '@nestjs/common';
import type { Request } from 'express';

// Define your user type for better type safety
interface CurrentUser {
  id: string;
  email?: string;
  name?: string;
  // Add other user properties as needed
}

export const CurrentUser = createParamDecorator(
  <K extends keyof CurrentUser>(key: K | undefined, ctx: ExecutionContext) => {
    const request = ctx.switchToHttp().getRequest() as Request & { user?: CurrentUser };
    const user = request.user;

    if (!user) {
      return null;
    }

    // Return specific property if key is provided
    if (key) {
      return user[key];
    }

    return user;
  },
);