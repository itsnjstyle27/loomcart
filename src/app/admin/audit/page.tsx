import type { Metadata } from "next";
import { Suspense } from "react";
import { z } from "zod";
import { requireAdminPage } from "@/server/auth/session";
import { assertCan } from "@/server/auth/authorization";
import { listAuditLog } from "@/server/audit/audit.service";
import { AdminHeading, AdminSkeleton, FilterTabs, Pager, Panel } from "@/components/admin/admin-ui";
import { formatDateTime } from "@/lib/utils";

export const metadata: Metadata = { title: "Audit log" };

const entityTypes = ["Product", "ProductVariant", "Order", "User", "Media"] as const;
const querySchema = z.object({
  entity: z.enum(entityTypes).optional().catch(undefined),
  page: z.coerce.number().int().min(1).max(10_000).catch(1),
});

export default function AdminAuditPage({ searchParams }: PageProps<"/admin/audit">) {
  return (
    <Suspense fallback={<AdminSkeleton />}>
      {searchParams.then((params) => (
        <Audit {...querySchema.parse(params)} />
      ))}
    </Suspense>
  );
}

function href(input: { entity?: string; page?: number }) {
  const params = new URLSearchParams();
  if (input.entity) params.set("entity", input.entity);
  if (input.page && input.page > 1) params.set("page", String(input.page));
  const query = params.toString();
  return `/admin/audit${query ? `?${query}` : ""}`;
}

const entityLabels: Record<(typeof entityTypes)[number], string> = { Product: "Products", ProductVariant: "Stock", Order: "Orders", User: "Customers", Media: "Media" };

function summarise(changes: unknown): string {
  if (!changes || typeof changes !== "object") return "";
  return Object.entries(changes as Record<string, unknown>)
    .slice(0, 6)
    .map(([key, value]) => {
      if (value && typeof value === "object" && "from" in value && "to" in value) {
        const change = value as { from: unknown; to: unknown };
        return `${key}: ${String(change.from)} → ${String(change.to)}`;
      }
      return `${key}: ${typeof value === "object" ? JSON.stringify(value) : String(value)}`;
    })
    .join(" · ")
    .slice(0, 400);
}

async function Audit({ entity, page }: z.infer<typeof querySchema>) {
  const user = await requireAdminPage();
  assertCan(user, "audit:read");
  const result = await listAuditLog({ entityType: entity, page });
  return (
    <>
      <AdminHeading title="Audit log" description="Every back-office change, written in the same transaction as the change itself. Sensitive values are redacted before they are stored." />
      <div className="mb-4">
        <FilterTabs label="Entity" active={entity ?? "ALL"} items={[{ key: "ALL", label: "Everything", href: href({}) }, ...entityTypes.map((key) => ({ key, label: entityLabels[key], href: href({ entity: key }) }))]} />
      </div>
      <Panel bodyClassName="p-0">
        {result.rows.length === 0 ? (
          <p className="px-5 py-16 text-center text-sm text-muted">Nothing recorded yet.</p>
        ) : (
          <ol>
            {result.rows.map((row) => (
              <li key={row.id} className="grid gap-1 border-t border-line px-5 py-3.5 text-sm first:border-t-0 md:grid-cols-[11rem_12rem_1fr] md:gap-4">
                <span className="text-xs text-muted tabular-nums">{formatDateTime(row.createdAt)}</span>
                <span>
                  <span className="font-mono text-xs">{row.action}</span>
                  <span className="block text-xs text-muted">{row.actor ? row.actor.name : "System"}</span>
                </span>
                <span className="min-w-0 text-xs text-ink-soft">
                  <span className="text-muted">
                    {row.entityType}
                    {row.entityId ? ` ${row.entityId.slice(0, 8)}…` : ""}
                  </span>
                  <span className="mt-0.5 block break-words">{summarise(row.changes)}</span>
                </span>
              </li>
            ))}
          </ol>
        )}
        <Pager page={result.page} pageCount={result.pageCount} href={(target) => href({ entity, page: target })} />
      </Panel>
    </>
  );
}
