import { Router } from 'express';
import { z } from 'zod';
import type { CodxStore } from '@codx/db';
import {
  ApiScopeSchema,
  NotFoundError,
  UnauthorizedError,
  generateToken,
  hashPassword,
  hashToken,
  verifyPassword,
} from '@codx/shared';
import { SESSION_COOKIE_NAME, createAuthMiddleware, requireScope } from '../middleware/auth.js';
import { routeParam } from '../middleware/route-param.js';

const RegisterSchema = z.object({
  email: z.string().email(),
  name: z.string().min(1).max(120),
  password: z.string().min(8).max(200),
  workspaceName: z.string().min(1).max(120).optional(),
});

const LoginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

const CreateTokenSchema = z.object({
  name: z.string().min(1).max(100),
  scopes: z.array(ApiScopeSchema).min(1),
  expiresInDays: z.number().int().min(1).max(365).optional(),
});

export function createAuthRouter(store: CodxStore): Router {
  const router = Router();
  const requireAuth = createAuthMiddleware(store);

  router.post('/auth/register', async (req, res, next) => {
    try {
      const body = RegisterSchema.parse(req.body);
      const slugBase = body.email.split('@')[0]?.replace(/[^a-z0-9-]/gi, '-').toLowerCase() ?? 'workspace';
      const slug = `${slugBase}-${Date.now().toString(36)}`;
      const created = await store.createUserWithTenant({
        email: body.email,
        name: body.name,
        passwordHash: hashPassword(body.password),
        tenantName: body.workspaceName ?? `${body.name}'s Workspace`,
        tenantSlug: slug,
      });

      const { rawToken, tokenHash } = generateToken('ses');
      const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
      await store.createSession({
        userId: created.user.id,
        tenantId: created.tenant.id,
        tokenHash,
        expiresAt,
      });

      await store.appendAuditLog({
        tenantId: created.tenant.id,
        userId: created.user.id,
        action: 'auth.register',
        resourceType: 'user',
        resourceId: created.user.id,
      });

      res.cookie(SESSION_COOKIE_NAME, rawToken, {
        httpOnly: true,
        sameSite: 'lax',
        path: '/',
        maxAge: 7 * 24 * 60 * 60 * 1000,
      });

      res.status(201).json({
        token: rawToken,
        user: { id: created.user.id, email: created.user.email, name: created.user.name },
        tenant: created.tenant,
      });
    } catch (err) {
      next(err);
    }
  });

  router.post('/auth/login', async (req, res, next) => {
    try {
      const body = LoginSchema.parse(req.body);
      const user = await store.getUserByEmail(body.email);
      if (!user || !verifyPassword(body.password, user.passwordHash)) {
        throw new UnauthorizedError('Invalid email or password');
      }

      const memberships = await store.listMembershipsForUser(user.id);
      const primary = memberships[0];
      if (!primary) {
        throw new UnauthorizedError('No workspace membership found for user');
      }

      const { rawToken, tokenHash } = generateToken('ses');
      const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
      await store.createSession({
        userId: user.id,
        tenantId: primary.tenantId,
        tokenHash,
        expiresAt,
      });

      await store.appendAuditLog({
        tenantId: primary.tenantId,
        userId: user.id,
        action: 'auth.login',
        resourceType: 'session',
      });

      res.cookie(SESSION_COOKIE_NAME, rawToken, {
        httpOnly: true,
        sameSite: 'lax',
        path: '/',
        maxAge: 7 * 24 * 60 * 60 * 1000,
      });

      res.json({
        token: rawToken,
        user: { id: user.id, email: user.email, name: user.name },
        tenant: primary.tenant,
      });
    } catch (err) {
      next(err);
    }
  });

  router.post('/auth/logout', requireAuth, async (req, res, next) => {
    try {
      const authHeader = req.headers.authorization;
      const cookieToken = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
      const rawToken = authHeader?.startsWith('Bearer ') ? authHeader.slice(7).trim() : cookieToken;
      if (rawToken) {
        await store.revokeSessionByTokenHash(hashToken(rawToken));
      }
      res.clearCookie(SESSION_COOKIE_NAME, { path: '/' });
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  router.get('/auth/me', requireAuth, async (req, res, next) => {
    try {
      const user = await store.getUserById(req.auth!.userId);
      const tenant = await store.getTenantById(req.auth!.tenantId);
      if (!user || !tenant) throw new NotFoundError('Account');
      res.json({
        user: { id: user.id, email: user.email, name: user.name },
        tenant,
        authType: req.auth!.authType,
        scopes: req.auth!.scopes,
      });
    } catch (err) {
      next(err);
    }
  });

  router.get('/tokens', requireAuth, requireScope('admin:all'), async (req, res, next) => {
    try {
      const tokens = await store.listApiTokens(req.auth!.tenantId);
      res.json({
        tokens: tokens.map((t) => ({
          id: t.id,
          name: t.name,
          prefixLabel: t.prefixLabel,
          scopes: t.scopes,
          expiresAt: t.expiresAt,
          revokedAt: t.revokedAt,
          lastUsedAt: t.lastUsedAt,
          createdAt: t.createdAt,
        })),
      });
    } catch (err) {
      next(err);
    }
  });

  router.post('/tokens', requireAuth, requireScope('admin:all'), async (req, res, next) => {
    try {
      const body = CreateTokenSchema.parse(req.body);
      const { rawToken, tokenHash, prefixLabel } = generateToken('codx');
      const expiresAt = body.expiresInDays
        ? new Date(Date.now() + body.expiresInDays * 24 * 60 * 60 * 1000).toISOString()
        : null;
      const created = await store.createApiToken({
        tenantId: req.auth!.tenantId,
        userId: req.auth!.userId,
        name: body.name,
        prefixLabel,
        tokenHash,
        scopes: body.scopes,
        expiresAt,
      });

      await store.appendAuditLog({
        tenantId: req.auth!.tenantId,
        userId: req.auth!.userId,
        action: 'token.create',
        resourceType: 'api_token',
        resourceId: created.id,
        details: { scopes: body.scopes },
      });

      res.status(201).json({
        token: rawToken,
        record: {
          id: created.id,
          name: created.name,
          prefixLabel: created.prefixLabel,
          scopes: created.scopes,
          expiresAt: created.expiresAt,
          createdAt: created.createdAt,
        },
      });
    } catch (err) {
      next(err);
    }
  });

  router.delete('/tokens/:id', requireAuth, requireScope('admin:all'), async (req, res, next) => {
    try {
      const revoked = await store.revokeApiToken(req.auth!.tenantId, routeParam(req.params, 'id'));
      if (!revoked) throw new NotFoundError('API Token');
      await store.appendAuditLog({
        tenantId: req.auth!.tenantId,
        userId: req.auth!.userId,
        action: 'token.revoke',
        resourceType: 'api_token',
        resourceId: routeParam(req.params, 'id'),
      });
      res.json({ revoked: true });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
