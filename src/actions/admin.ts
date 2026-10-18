"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { requestMeta, requireUser } from "@/server/auth/session";
import { assertCan, type Permission } from "@/server/auth/authorization";
import { saveProduct, setProductStatus } from "@/server/admin/product-admin.service";
import { setCustomerStatus } from "@/server/admin/customer-admin.service";
import { adjustStock } from "@/server/inventory/inventory.service";
import { invalidateProducts } from "@/server/cache/invalidation";
import { transitionFulfilment } from "@/server/orders/order.service";
import { refundOrder } from "@/server/payments/payment.service";
import { ValidationError, isAppError } from "@/server/errors";
import { reportError } from "@/server/observability/logger";
import { audit } from "@/server/audit/audit.service";
import { prisma } from "@/server/db/client";
import { errorState, echo, type FormState } from "@/actions/form-state";

/**
 * Back-office Server Actions. Server Actions are public endpoints, so every action
 * re-authenticates, checks a permission (never a role), validates its input with zod and
 * records an audit entry inside the same transaction as the change (in the services).
 */
async function operator(permission: Permission) {
  const user = await requireUser();
  assertCan(user, permission);
  const { requestId } = await requestMeta();
  return { user, requestId };
}

function parse<T extends z.ZodType>(schema: T, data: unknown): z.output<T> {
  const parsed = schema.safeParse(data);
  if (!parsed.success) throw ValidationError.fromZod(parsed.error);
  return parsed.data;
}

function field(formData: FormData, name: string): string {
  const value = formData.get(name);
  return typeof value === "string" ? value : "";
}

// ─── Products ──────────────────────────────────────────────────────────────────────────────

export type SaveProductResult = { ok: true; id: string; slug: string } | { ok: false; message: string; fieldErrors?: Record<string, string[]> };

/** Called directly by the product editor with its typed form values (not FormData). */
export async function saveProductAction(productId: string | null, input: unknown): Promise<SaveProductResult> {
  try {
    const { user, requestId } = await operator("catalog:write");
    const id = productId === null ? undefined : parse(z.uuid(), productId);
    const saved = await saveProduct(input, { userId: user.id, requestId }, id);
    refresh();
    return { ok: true, ...saved };
  } catch (error) {
    if (error instanceof ValidationError) return { ok: false, message: error.message, fieldErrors: error.fieldErrors };
    if (isAppError(error) && error.expose) return { ok: false, message: error.message };
    reportError(error, { surface: "admin.saveProduct" });
    return { ok: false, message: "The product could not be saved. Please try again." };
  }
}

const statusSchema = z.object({ productId: z.uuid(), status: z.enum(["DRAFT", "ACTIVE", "ARCHIVED"]) });

export async function setProductStatusAction(_previous: FormState, formData: FormData): Promise<FormState> {
  try {
    const { user, requestId } = await operator("catalog:write");
    const input = parse(statusSchema, { productId: field(formData, "productId"), status: field(formData, "status") });
    await setProductStatus(input.productId, input.status, { userId: user.id, requestId });
    refresh();
    return { status: "success", message: input.status === "ACTIVE" ? "Published." : input.status === "ARCHIVED" ? "Archived." : "Moved to drafts." };
  } catch (error) {
    return errorState(error);
  }
}

// ─── Inventory ─────────────────────────────────────────────────────────────────────────────

const adjustSchema = z.object({
  variantId: z.uuid(),
  type: z.enum(["RESTOCK", "ADJUSTMENT"]),
  delta: z.coerce.number().int("Whole units only."),
  reason: z.string().trim().min(3, "Add a short reason for the ledger.").max(200),
  idempotencyKey: z.uuid(),
});

export async function adjustStockAction(_previous: FormState, formData: FormData): Promise<FormState> {
  const values = echo(formData, ["delta", "reason", "type"] as const);
  try {
    const { user } = await operator("inventory:write");
    const parsed = adjustSchema.safeParse(Object.fromEntries(["variantId", "type", "delta", "reason", "idempotencyKey"].map((name) => [name, field(formData, name)])));
    if (!parsed.success) throw ValidationError.fromZod(parsed.error);
    const input = parsed.data;
    const result = await adjustStock({
      variantId: input.variantId,
      type: input.type,
      delta: input.delta,
      reason: input.reason,
      actorUserId: user.id,
      idempotencyKey: `admin-adjust:${input.idempotencyKey}`,
    });
    await audit(prisma, { actorUserId: user.id, action: "inventory.adjust", entityType: "ProductVariant", entityId: input.variantId, changes: { type: input.type, delta: input.delta, reason: input.reason, stockAfter: result.stockQuantity } });
    invalidateProducts([{ id: result.productId }]);
    refresh();
    return { status: "success", message: `Stock is now ${result.stockQuantity} (${result.stockQuantity - result.reservedQuantity} available).` };
  } catch (error) {
    return errorState(error, values);
  }
}

// ─── Orders ────────────────────────────────────────────────────────────────────────────────

const fulfilmentSchema = z.object({
  orderId: z.uuid(),
  to: z.enum(["PROCESSING", "SHIPPED", "DELIVERED"]),
  trackingCarrier: z.string().trim().max(80).optional(),
  trackingNumber: z.string().trim().max(80).optional(),
  note: z.string().trim().max(300).optional(),
});

export async function transitionOrderAction(_previous: FormState, formData: FormData): Promise<FormState> {
  const values = echo(formData, ["trackingCarrier", "trackingNumber", "note"] as const);
  try {
    const { user, requestId } = await operator("orders:write:any");
    const parsed = fulfilmentSchema.safeParse({
      orderId: field(formData, "orderId"),
      to: field(formData, "to"),
      trackingCarrier: field(formData, "trackingCarrier") || undefined,
      trackingNumber: field(formData, "trackingNumber") || undefined,
      note: field(formData, "note") || undefined,
    });
    if (!parsed.success) throw ValidationError.fromZod(parsed.error);
    const order = await transitionFulfilment({ ...parsed.data, actorUserId: user.id, requestId });
    refresh();
    return { status: "success", message: `Order marked ${order.statusLabel.toLowerCase()}.` };
  } catch (error) {
    return errorState(error, values);
  }
}

const refundSchema = z.object({
  orderId: z.uuid(),
  amountRupees: z
    .string()
    .trim()
    .transform((value) => (value === "" ? undefined : Number(value)))
    .pipe(z.number().positive("Enter a positive amount.").multipleOf(0.01, "Use at most two decimals.").optional()),
  reason: z.string().trim().min(5, "Give a reason (shown to the customer).").max(300),
  restock: z.enum(["on"]).optional(),
});

export async function refundOrderAction(_previous: FormState, formData: FormData): Promise<FormState> {
  const values = echo(formData, ["amountRupees", "reason"] as const);
  try {
    const { user, requestId } = await operator("orders:refund");
    const parsed = refundSchema.safeParse({ orderId: field(formData, "orderId"), amountRupees: field(formData, "amountRupees"), reason: field(formData, "reason"), restock: formData.get("restock") ?? undefined });
    if (!parsed.success) throw ValidationError.fromZod(parsed.error);
    const input = parsed.data;
    await refundOrder(input.orderId, {
      amountMinor: input.amountRupees === undefined ? undefined : Math.round(input.amountRupees * 100),
      reason: input.reason,
      restock: input.restock === "on",
      actorUserId: user.id,
      requestId,
    });
    refresh();
    return { status: "success", message: "Refund started. The order updates when the gateway confirms it." };
  } catch (error) {
    return errorState(error, values);
  }
}

// ─── Customers ─────────────────────────────────────────────────────────────────────────────

const customerStatusSchema = z.object({ customerId: z.uuid(), status: z.enum(["ACTIVE", "SUSPENDED"]), reason: z.string().max(300) });

export async function setCustomerStatusAction(_previous: FormState, formData: FormData): Promise<FormState> {
  const values = echo(formData, ["reason"] as const);
  try {
    const { user, requestId } = await operator("customers:write");
    const input = parse(customerStatusSchema, { customerId: field(formData, "customerId"), status: field(formData, "status"), reason: field(formData, "reason") });
    await setCustomerStatus({ ...input, actorUserId: user.id, requestId });
    refresh();
    return { status: "success", message: input.status === "SUSPENDED" ? "Account suspended and signed out everywhere." : "Account reinstated." };
  } catch (error) {
    return errorState(error, values);
  }
}
