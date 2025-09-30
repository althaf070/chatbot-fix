// src/common/decorators/auth-protected.decorator.ts
import { applyDecorators } from '@nestjs/common';
import { ApiBearerAuth } from '@nestjs/swagger';

export function AuthProtected() {
  return applyDecorators(
    ApiBearerAuth('JWT-auth'),
  );
}
