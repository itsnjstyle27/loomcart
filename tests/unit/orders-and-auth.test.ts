import { describe, expect, it } from "vitest";
import { assertTransition, canTransition, customerCanCancel, fulfilmentTransitions } from "@/server/orders/order-state";
import { assertCan, can, canAccessAdmin, canAccessOrder, permissions } from "@/server/auth/authorization";
import { ForbiddenError } from "@/server/errors";
import { safeNextPath } from "@/shared/schemas/auth";

describe("order state machine", () => {
  it("allows the happy path", () => {
    for (const [from, to] of [
      ["PENDING_PAYMENT", "PAID"],
      ["PAID", "PROCESSING"],
      ["PROCESSING", "SHIPPED"],
      ["SHIPPED", "DELIVERED"],
      ["REFUND_PENDING", "REFUNDED"],
    ] as const) {
      expect(canTransition(from, to)).toBe(true);
    }
  });

  it("supports late captures after expiry or cancellation", () => {
    expect(canTransition("EXPIRED", "PAID")).toBe(true);
    expect(canTransition("CANCELLED", "REFUND_PENDING")).toBe(true);
  });

  it("rejects illegal edges with a descriptive conflict", () => {
    expect(canTransition("DELIVERED", "PAID")).toBe(false);
    expect(canTransition("REFUNDED", "PAID")).toBe(false);
    expect(canTransition("PENDING_PAYMENT", "SHIPPED")).toBe(false);
    expect(() => assertTransition("SHIPPED", "PAID")).toThrow(/cannot move from shipped to paid/);
  });

  it("only lets customers cancel before dispatch", () => {
    expect(customerCanCancel("PAID")).toBe(true);
    expect(customerCanCancel("PROCESSING")).toBe(true);
    expect(customerCanCancel("SHIPPED")).toBe(false);
  });

  it("keeps operator transitions a subset of the legal graph", () => {
    for (const [from, targets] of Object.entries(fulfilmentTransitions)) {
      for (const to of targets ?? []) expect(canTransition(from as never, to)).toBe(true);
    }
  });
});

describe("authorization", () => {
  const customer = { id: "u1", role: "CUSTOMER" as const };
  const admin = { id: "a1", role: "ADMIN" as const };

  it("grants admins every permission and customers only catalogue reads", () => {
    for (const permission of permissions) expect(can(admin, permission)).toBe(true);
    expect(can(customer, "catalog:read")).toBe(true);
    expect(can(customer, "orders:refund")).toBe(false);
    expect(can(null, "catalog:read")).toBe(false);
  });

  it("throws ForbiddenError when a permission is missing", () => {
    expect(() => assertCan(customer, "inventory:write")).toThrow(ForbiddenError);
    expect(() => assertCan(admin, "inventory:write")).not.toThrow();
  });

  it("gates the admin area and protects orders from other customers (IDOR)", () => {
    expect(canAccessAdmin(customer)).toBe(false);
    expect(canAccessAdmin(admin)).toBe(true);
    expect(canAccessOrder(customer, "u1")).toBe(true);
    expect(canAccessOrder(customer, "someone-else")).toBe(false);
    expect(canAccessOrder(admin, "someone-else")).toBe(true);
  });
});

describe("safeNextPath (open-redirect protection)", () => {
  it("keeps same-site paths", () => {
    expect(safeNextPath("/account/orders")).toBe("/account/orders");
    expect(safeNextPath("/products?category=shirts")).toBe("/products?category=shirts");
  });

  it("rejects absolute, protocol-relative and backslash URLs", () => {
    for (const value of ["https://evil.test", "//evil.test", "/\\evil.test", "javascript:alert(1)", 42, null]) {
      expect(safeNextPath(value, "/account")).toBe("/account");
    }
  });
});
