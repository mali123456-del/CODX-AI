import { describe, expect, it } from 'vitest';
import { ValidationError } from '@codx/shared';
import { routeParam } from '../../apps/api/src/middleware/route-param.js';

describe('routeParam', () => {
  it('returns a valid single route segment', () => {
    expect(routeParam({ id: 'project_123e4567-e89b-12d3-a456-426614174000' }, 'id'))
      .toBe('project_123e4567-e89b-12d3-a456-426614174000');
  });

  it.each([
    ['missing', {}],
    ['empty', { id: '' }],
    ['array', { id: ['first', 'second'] }],
    ['slash traversal', { id: '../secret' }],
    ['space', { id: 'bad id' }],
  ])('rejects %s values as a client validation error', (_label, params) => {
    try {
      routeParam(params, 'id');
      throw new Error('Expected invalid route parameter to throw');
    } catch (error) {
      expect(error).toBeInstanceOf(ValidationError);
      expect((error as ValidationError).statusCode).toBe(400);
    }
  });
});
