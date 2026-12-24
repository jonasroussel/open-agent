import { API_ROUTES, isLocale, type InviteUserResponse, type ListAdminUsersResponse } from '@open-agent/shared';
import type { BunRequest } from 'bun';

import type { Models } from '../../application/models.ts';
import type { Quotas } from '../../application/quotas.ts';
import type { UserAccess } from '../../application/user-access.ts';
import type { User } from '../../domain/user.ts';
import { error, readJson } from './http.ts';
import { toAdminUserDto } from './presenters.ts';

export type AdminHttpDependencies = {
  signedInUser: (request: BunRequest) => Promise<User | null>;
  userAccess: UserAccess;
  quotas: Quotas;
  models: Models;
};

/** Why a model was refused, for a role or for one person. */
export const MODEL_STATUS = { invalid_request: 400, model_not_found: 404, model_unsuitable: 422 } as const;

/** Checked on every request: a revoked or demoted admin loses the panel at once. */
export function adminOnly(signedInUser: (request: BunRequest) => Promise<User | null>) {
  return async (request: BunRequest, handle: (admin: User) => Promise<Response>) => {
    const user = await signedInUser(request);
    if (!user) return error('not_signed_in', 401);
    if (user.role !== 'admin') return error('not_admin', 403);
    return handle(user);
  };
}

export function createAdminRoutes({ signedInUser, userAccess, quotas, models }: AdminHttpDependencies) {
  const withAdmin = adminOnly(signedInUser);
  const adminUserDto = async (user: User) => toAdminUserDto(user, await quotas.of(user));

  return {
    [API_ROUTES.adminUsers]: {
      GET: (request: BunRequest) =>
        withAdmin(request, async () => {
          const users = await userAccess.list();
          const quotaOf = await quotas.ofEveryone(users);
          return Response.json({
            users: users.map((user) => toAdminUserDto(user, quotaOf.get(user.id)!)),
          } satisfies ListAdminUsersResponse);
        }),
      POST: (request: BunRequest) =>
        withAdmin(request, async (admin) => {
          const body = await readJson(request);
          if (typeof body?.email !== 'string' || !isLocale(body.locale)) return error('invalid_request', 400);
          const result = await userAccess.invite(admin, body.email, body.locale);
          if (result.ok) return Response.json({ user: await adminUserDto(result.user) } satisfies InviteUserResponse);
          return error(result.reason, result.reason === 'email_failed' ? 502 : 400);
        }),
    },

    [API_ROUTES.adminUser]: {
      PATCH: (request: BunRequest<typeof API_ROUTES.adminUser>) =>
        withAdmin(request, async () => {
          const userId = Number(request.params.userId);
          if (!Number.isInteger(userId)) return error('not_found', 404);
          const body = await readJson(request);
          // One change at a time: the name, or the quota.
          const result =
            body && 'name' in body
              ? await userAccess.rename(userId, body.name)
              : await quotas.setLimit(userId, body?.monthlyQuotaUsd);
          if (!result.ok) return error(result.reason, result.reason === 'not_found' ? 404 : 400);
          return Response.json(await adminUserDto(result.user));
        }),
      DELETE: (request: BunRequest<typeof API_ROUTES.adminUser>) =>
        withAdmin(request, async (admin) => {
          const userId = Number(request.params.userId);
          if (!Number.isInteger(userId)) return error('not_found', 404);
          const result = await userAccess.revoke(admin, userId);
          if (result.ok) return new Response(null, { status: 204 });
          return error(result.reason, result.reason === 'not_found' ? 404 : 409);
        }),
    },

    [API_ROUTES.adminUserModel]: {
      PUT: (request: BunRequest<typeof API_ROUTES.adminUserModel>) =>
        withAdmin(request, async () => {
          const userId = Number(request.params.userId);
          if (!Number.isInteger(userId)) return error('not_found', 404);
          const body = await readJson(request);
          const result = await models.setPersonal(userId, request.params.role, body?.modelId).catch(() => null);
          if (!result) return error('model_unavailable', 503);
          if (!result.ok) {
            return error(result.reason, result.reason === 'not_found' ? 404 : MODEL_STATUS[result.reason]);
          }
          return Response.json(await adminUserDto(result.user));
        }),
    },
  };
}
