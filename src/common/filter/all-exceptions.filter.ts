import {
    ExceptionFilter,
    Catch,
    ArgumentsHost,
    HttpException,
    HttpStatus,
  } from '@nestjs/common';
  import { Request, Response } from 'express';
  import { Logger } from '@nestjs/common';
  
  @Catch() // Catch ALL exceptions
  export class AllExceptionsFilter implements ExceptionFilter {
    private readonly logger = new Logger(AllExceptionsFilter.name);
  
    catch(exception: unknown, host: ArgumentsHost) {
      const ctx = host.switchToHttp();
      const response = ctx.getResponse<Response>();
      const request = ctx.getRequest<Request>();
  
      // Default error values
      let status = HttpStatus.INTERNAL_SERVER_ERROR;
      let message = 'Internal server error';
      let errorName = 'Error';
  
      if (exception instanceof HttpException) {
        status = exception.getStatus();
        const res = exception.getResponse();
  
        // Handle when Nest returns string or object
        message =
          typeof res === 'string'
            ? res
            : (res as Record<string, any>)?.message || message;
  
        errorName = exception.name;
      } else if (exception instanceof Error) {
        // Non-HTTP errors
        message = exception.message || message;
        errorName = exception.name || errorName;
      }
  
      // Structured log
      this.logger.error({
        timestamp: new Date().toISOString(),
        method: request.method,
        path: request.url,
        status,
        errorName,
        message,
        stack: process.env.NODE_ENV === 'production' ? undefined : (exception as any)?.stack,
      });
  
      // Clean response
      response.status(status).json({
        statusCode: status,
        error: errorName,
        message:
          process.env.NODE_ENV === 'production'
            ? typeof message === 'string'
              ? message
              : 'Something went wrong'
            : message,
        timestamp: new Date().toISOString(),
        path: request.url,
        requestId: (request as any)?.id || undefined,
      });
    }
  }
  