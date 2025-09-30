import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import { ApiTokenService } from 'src/modules/settings/apitoken/apitoken.service';


@Injectable()
export class ApiTokenGuard implements CanActivate {
  constructor(private readonly apiTokenService: ApiTokenService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest();
    const authHeader = request.headers['authorization'];

    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      throw new UnauthorizedException('Missing or invalid API token');
    }

    const token = authHeader.replace('Bearer ', '').trim();
    const isValid = await this.apiTokenService.validateToken(token);

    if (!isValid) {
      throw new UnauthorizedException('Invalid API token');
    }

    return true;
  }
}
