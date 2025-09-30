import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from '@nestjs/common';
import { Observable } from 'rxjs';
import { map } from 'rxjs/operators';

interface FormattedResponse {
  success: boolean;
  message: string;
  data?: unknown;
  meta?: unknown;
}

@Injectable()
export class ResponseFormatterInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const controllerName = context.getClass().name;

    // Skip formatting for WebhookController
    if (controllerName === 'WebhookController') {
      return next.handle();
    }

    const formattedControllerName = controllerName.replace('Controller', '');
    const methodName = context.getHandler().name;

    const actionMap: Record<string, string> = {
      create: 'created',
      findOne: 'retrieved',
      findAll: 'retrieved',
      update: 'updated',
      remove: 'deleted',
      delete: 'deleted',
    };

    return next.handle().pipe(
      map((originalData) => {
        // Skip formatting for string responses (additional safeguard)
        if (typeof originalData === 'string') {
          return originalData;
        }

        // Skip formatting for error responses
        if (
          originalData &&
          typeof originalData === 'object' &&
          ('error' in originalData || 'statusCode' in originalData)
        ) {
          return originalData;
        }

        // Handle structured responses
        if (
          originalData &&
          typeof originalData === 'object' &&
          ('data' in originalData || 'message' in originalData)
        ) {
          return { ...originalData };
        }

        // Default formatted response
        const response: FormattedResponse = {
          success: true,
          message: `${formattedControllerName} ${actionMap[methodName] || 'processed'} successfully`,
          data: originalData,
        };

        // Handle paginated responses
        if (originalData && typeof originalData === 'object' && 'meta' in originalData) {
          response.meta = (originalData as { meta: unknown }).meta;
        }

        return response;
      }),
    );
  }
}