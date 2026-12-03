import type { NextFunction, Request, Response } from 'express';
import { ZodError } from 'zod';
import { CodxError } from '@codx/shared';

export function errorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction): void {
  if (err instanceof CodxError) {
    res.status(err.statusCode).json({
      error: {
        code: err.code,
        message: err.message,
        ...(err.details ? { details: err.details } : {}),
      },
    });
    return;
  }

  if (err instanceof ZodError) {
    res.status(400).json({
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Invalid request payload',
        details: { issues: err.issues },
      },
    });
    return;
  }

  console.error('[CODX API Error]', err instanceof Error ? err.message : String(err));
  res.status(500).json({
    error: {
      code: 'INTERNAL_ERROR',
      message: 'An unexpected internal error occurred',
    },
  });
}
