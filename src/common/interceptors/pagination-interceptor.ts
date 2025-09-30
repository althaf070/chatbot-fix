// interceptors/pagination.interceptor.ts
import {
    Injectable,
    NestInterceptor,
    ExecutionContext,
    CallHandler,
  } from '@nestjs/common';
  import { Observable, map } from 'rxjs';
  
  @Injectable()
  export class PaginationInterceptor implements NestInterceptor {
    intercept(context: ExecutionContext, next: CallHandler): Observable<any> {
      return next.handle().pipe(
        map((data) => {
          // Only apply if the response looks like pagination data
          if (
            data &&
            typeof data === 'object' &&
            'data' in data &&
            'total' in data &&
            'page' in data &&
            'limit' in data
          ) {
            const totalPages = Math.ceil(data.total / data.limit);
  
            return {
              data: data.data,
              meta: {
                total: data.total,
                page: data.page,
                limit: data.limit,
                totalPages,
                hasNextPage: data.page < totalPages,
                hasPrevPage: data.page > 1,
              },
            };
          }
          return data;
        }),
      );
    }
  }
  