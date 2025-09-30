import {
    CanActivate,
    ExecutionContext,
    Injectable,
    UnauthorizedException,
  } from '@nestjs/common';
  import { Reflector } from '@nestjs/core';
  import { Request } from 'express';
import { IS_PUBLIC_KEY } from 'src/common/decoraters/public.decorater';

  import { AuthService } from 'src/modules/auth/auth.service';
  
  interface JwtPayload {
    sub: string;
    email: string;
  }
  
  @Injectable()
  export class AuthGuard implements CanActivate {
    constructor(
      private readonly reflector: Reflector,
      private readonly authService: AuthService,
    ) {}
  
      async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    if (isPublic) {
      return true;
    }

    const request = context.switchToHttp().getRequest<Request>();
    const token = this.extractTokenFromHeader(request);

    if (!token) {
      throw new UnauthorizedException('Authentication token missing');
    }

    try {
      // Use the auth service's verifyToken method which has proper error handling
      const payload = await this.authService.verifyToken(token);

      const user = await this.authService.verifyUser(payload.sub);
      if (!user) {
        throw new UnauthorizedException('User not found');
      }

      request['user'] = {
        id: user.id,
        email: user.email,
        name: user.name,
 
      };

      return true;
    } catch (error) {
      console.error('Auth guard error:', error.message);
      throw new UnauthorizedException('Invalid or expired token');
    }
  }
  
    private extractTokenFromHeader(request: Request): string | undefined {
      const authHeader = request.headers.authorization;
      if (!authHeader) {
        return undefined;
      }
  
      const [type, token] = authHeader.trim().split(/\s+/);
      if (type?.toLowerCase() === 'bearer' && token) {
        // Ensure we're not returning "Bearer" as part of the token
        return token.trim();
      }
      return undefined;
    }
  }