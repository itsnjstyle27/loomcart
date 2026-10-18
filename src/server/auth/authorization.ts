import type { UserRole } from "@/generated/prisma/enums";
import { ForbiddenError } from "@/server/errors";

/**
 * Authorization is separate from authentication: the session layer answers "who is this?",
 * this module answers "may they do that?".
 *
 *  - Role-based permissions: a static role → permission matrix. Adding a role (e.g.
 *    SUPPORT, WAREHOUSE) is an enum value plus one entry here; call sites ask for a
 *    permission, never for a role, so they do not change.
 *  - Resource policies: ownership checks (an order, address, review belongs to its user).
 *    Services always scope queries by the authenticated user id as well, so an IDOR attempt
 *    finds nothing rather than relying on a single check.
 */
export const permissions = [
  "catalog:read",
  "catalog:write",
  "inventory:write",
  "orders:read:any",
  "orders:write:any",
  "orders:refund",
  "customers:read",
  "customers:write",
  "analytics:read",
  "audit:read",
  "media:upload",
] as const;

export type Permission = (typeof permissions)[number];

const rolePermissions: Record<UserRole, readonly Permission[]> = {
  CUSTOMER: ["catalog:read"],
  ADMIN: permissions,
};

export type Principal = { id: string; role: UserRole };

export function can(principal: Principal | null | undefined, permission: Permission): boolean {
  if (!principal) return false;
  return rolePermissions[principal.role].includes(permission);
}

export function assertCan(principal: Principal | null | undefined, permission: Permission): void {
  if (!can(principal, permission)) throw new ForbiddenError();
}

/** Admin area is visible to any role holding at least one back-office permission. */
export function canAccessAdmin(principal: Principal | null | undefined): boolean {
  return can(principal, "analytics:read") || can(principal, "orders:read:any") || can(principal, "catalog:write");
}

export function ownsResource(principal: Principal | null | undefined, ownerId: string): boolean {
  return Boolean(principal && principal.id === ownerId);
}

/** Owner or an operator with the matching "any" permission. */
export function canAccessOrder(principal: Principal | null | undefined, orderOwnerId: string): boolean {
  return ownsResource(principal, orderOwnerId) || can(principal, "orders:read:any");
}
