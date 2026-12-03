import { ValidationError } from '@codx/shared';

/** Read one route segment safely across Express 4/5 type definitions. */
export function routeParam(params: Record<string, unknown>, name: string): string {
  const value = params[name];
  if (typeof value !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/.test(value)) {
    throw new ValidationError(`Invalid route parameter: ${name}`);
  }
  return value;
}
