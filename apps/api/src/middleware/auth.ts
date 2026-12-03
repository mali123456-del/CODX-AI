import type { NextFunction, Request, Response } from 'express';
import type { CodxStore } from '@codx/db';
import { ForbiddenError, UnauthorizedError, hashToken, type ApiScope } from '@codx/shared';

export interface AuthContext {
  userId: string;
  tenantId: string;
  authType: 'session' | 'api_token';
  scopes: ApiScope[] | 'full';
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      auth?: AuthContext;
    }
  }
}

export const SESSION_COOKIE_NAME = 'codx_session';

export function createAuthMiddleware(store: CodxStore) {
  return async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    try {
      const authHeader = req.headers.authorization;
      const cookieToken = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;

      let rawToken: string | undefined;
      if (authHeader && authHeader.startsWith('Bearer ')) {
        rawToken = authHeader.slice(7).trim();
      } else if (cookieToken) {
        rawToken = cookieToken;
      }

      if (!rawToken) {
        return next(new UnauthorizedError('Authentication token or session required'));
      }

      const tokenHash = hashToken(rawToken);
      const session = await store.getActiveSessionByTokenHash(tokenHash);
      if (session) {
        const membership = await store.getMembership(session.tenantId, session.userId);
        if (!membership) {
          return next(new ForbiddenError('Tenant membership is no longer valid'));
        }
        req.auth = {
          userId: session.userId,
          tenantId: session.tenantId,
          authType: 'session',
          scopes: 'full',
        };
        return next();
      }

      const apiToken = await store.getActiveApiTokenByHash(tokenHash);
      if (apiToken) {
        const membership = await store.getMembership(apiToken.tenantId, apiToken.userId);
        if (!membership) {
          return next(new ForbiddenError('Tenant membership is no longer valid'));
        }
        req.auth = {
          userId: apiToken.userId,
          tenantId: apiToken.tenantId,
          authType: 'api_token',
          scopes: apiToken.scopes,
        };
        return next();
      }

      return next(new UnauthorizedError('Invalid, expired, or revoked credentials'));
    } catch (err) {
      next(err);
    }
  };
}

export function requireScope(scope: ApiScope) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.auth) {
      return next(new UnauthorizedError());
    }
    if (req.auth.scopes === 'full' || req.auth.scopes.includes('admin:all') || req.auth.scopes.includes(scope)) {
      return next();
    }
    return next(new ForbiddenError(`Missing required API token scope: ${scope}`));
  };
}
