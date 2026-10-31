import { privacySafeSignal } from '../../infrastructure/diagnostics/diagnostics';
import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
} from '@nestjs/common';
import { Response } from 'express';
import { Prisma } from '../../generated/prisma/client';

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost): void {
    const response = host.switchToHttp().getResponse<Response>();
    const { status, body } = this.resolve(exception);

    if (status >= 500) {
      privacySafeSignal('http_server_error', { status });
    }

    response.status(status).json(body);
  }

  private resolve(exception: unknown): { status: number; body: object } {
    if (exception instanceof HttpException) {
      return {
        status: exception.getStatus(),
        body: exception.getResponse() as object,
      };
    }

    if (exception instanceof Prisma.PrismaClientKnownRequestError) {
      return this.resolvePrismaKnownError(exception);
    }

    const code = this.extractPrismaLikeCode(exception);
    if (code?.startsWith('P1')) {
      return this.buildBody(
        HttpStatus.SERVICE_UNAVAILABLE,
        'Database unavailable',
      );
    }

    return this.buildBody(
      HttpStatus.INTERNAL_SERVER_ERROR,
      'Internal server error',
    );
  }

  private resolvePrismaKnownError(
    exception: Prisma.PrismaClientKnownRequestError,
  ): { status: number; body: object } {
    switch (exception.code) {
      case 'P2002':
        return this.buildBody(
          HttpStatus.CONFLICT,
          'A conflicting record already exists',
        );
      case 'P2025':
        return this.buildBody(HttpStatus.NOT_FOUND, 'Record not found');
      // Foreign key violation, in either direction: a referenced row is
      // missing (e.g. writing under an organization not yet mirrored from
      // WorkOS) or the row being deleted is still referenced. Both are
      // client-visible conflicts, not server faults.
      case 'P2003':
        return this.buildBody(
          HttpStatus.CONFLICT,
          'A related record is missing or still referenced',
        );
      case 'P1001':
        return this.buildBody(
          HttpStatus.SERVICE_UNAVAILABLE,
          'Database unavailable',
        );
      default:
        return this.buildBody(
          HttpStatus.INTERNAL_SERVER_ERROR,
          'Internal server error',
        );
    }
  }

  private extractPrismaLikeCode(exception: unknown): string | undefined {
    if (typeof exception !== 'object' || exception === null) {
      return undefined;
    }
    const code = (exception as Record<string, unknown>).code;
    return typeof code === 'string' ? code : undefined;
  }

  private static readonly ERROR_PHRASES: Partial<Record<number, string>> = {
    [HttpStatus.NOT_FOUND]: 'Not Found',
    [HttpStatus.CONFLICT]: 'Conflict',
    [HttpStatus.SERVICE_UNAVAILABLE]: 'Service Unavailable',
    [HttpStatus.INTERNAL_SERVER_ERROR]: 'Internal Server Error',
  };

  private buildBody(
    statusCode: number,
    message: string,
  ): { status: number; body: object } {
    return {
      status: statusCode,
      body: {
        statusCode,
        message,
        error: AllExceptionsFilter.ERROR_PHRASES[statusCode] ?? 'Error',
      },
    };
  }
}
