export class CodxError extends Error {
  public readonly code: string;
  public readonly statusCode: number;
  public readonly details?: Record<string, unknown>;

  constructor(
    code: string,
    message: string,
    statusCode = 400,
    details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = 'CodxError';
    this.code = code;
    this.statusCode = statusCode;
    this.details = details;
  }
}

export class UnauthorizedError extends CodxError {
  constructor(message = 'Authentication required') {
    super('UNAUTHORIZED', message, 401);
  }
}

export class ForbiddenError extends CodxError {
  constructor(message = 'Access denied') {
    super('FORBIDDEN', message, 403);
  }
}

export class NotFoundError extends CodxError {
  constructor(resource = 'Resource') {
    super('NOT_FOUND', `${resource} not found`, 404);
  }
}

export class ConflictError extends CodxError {
  constructor(message: string) {
    super('CONFLICT', message, 409);
  }
}

export class ValidationError extends CodxError {
  constructor(message: string, details?: Record<string, unknown>) {
    super('VALIDATION_ERROR', message, 400, details);
  }
}

export class SecurityViolationError extends CodxError {
  constructor(code: string, message: string, details?: Record<string, unknown>) {
    super(code, message, 403, details);
  }
}

export class ProviderError extends CodxError {
  public readonly provider: string;
  public readonly category:
    | 'missing_credentials'
    | 'unauthorized'
    | 'rate_limited'
    | 'quota_exceeded'
    | 'model_unavailable'
    | 'timeout'
    | 'invalid_request'
    | 'upstream_error'
    | 'network_error';
  public readonly retryable: boolean;

  constructor(
    provider: string,
    category: ProviderError['category'],
    message: string,
    statusCode = 502,
    retryable = false,
    details?: Record<string, unknown>,
  ) {
    super(`PROVIDER_${category.toUpperCase()}`, message, statusCode, details);
    this.provider = provider;
    this.category = category;
    this.retryable = retryable;
  }
}
