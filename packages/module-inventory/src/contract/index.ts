import { createClient as createCoreClient } from "@cofounderai/core/db/server";
import { hasModule } from "@cofounderai/core/licensing/queries";
import { resolveBusinessSlugById } from "@cofounderai/core/businesses/resolve";
import { fetchAllRows } from "@cofounderai/core/exports/fetch-all";
import { hasPermission } from "@cofounderai/core/rbac/require-permission";
import { publish } from "@cofounderai/core/events/mutations";
import { addPartyRole } from "@cofounderai/core/parties/mutations";
import { createClient } from "../db/server";
import { getDashboardSummary } from "../lib/dashboard/queries";
import { createSalesOrder } from "../lib/sales-orders/mutations";
import { inr, num } from "@cofounderai/core/lib/format";
import type {
  ContractAvailability,
  ContractLowStockAlert,
  ContractOrderSummary,
  ContractResult,
  ContractStockPosition,
  ContractSubstitute,
  ContractWarehouse,
  CreateFulfillmentRequestInput,
  FulfillmentStatus,
  UpsertItemInput,
} from "./types";
import type { ShellAlert } from "@cofounderai/core/shell/types";

/**
 * module-inventory's public API surface (00-MASTER-PLAN.md §6 mechanism 2; SP-9) -- the
 * ONLY thing another module may import from this package (CLAUDE.md's architecture rule
 * #3, CI-enforced by lint:boundaries). Every function here runs as the calling user
 * through the normal RLS-scoped client, same as this module's own routes -- there's no
 * privileged path for a cross-module call; a caller must itself be a member of the
 * business it's asking about, same as any direct write would require.
 */

async function coreClient() {
  return createCoreClient({ schema: "core" });
}

async function requireLicensed(businessId: string): Promise<"MODULE_NOT_LICENSED" | null> {
  const licensed = await hasModule(businessId, "inventory");
  return licensed ? null : "MODULE_NOT_LICENSED";
}

/** Active warehouses for a business -- e.g. for another module's own "where should this
 * be fulfilled from" picker. */
export async function listWarehouses(businessId: string): Promise<ContractResult<ContractWarehouse[]>> {
  const licenseError = await requireLicensed(businessId);
  if (licenseError) return { ok: false, error: licenseError };

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("warehouses")
    .select("id, name, code")
    .eq("business_id", businessId)
    .eq("is_active", true)
    .order("name");
  if (error) return { ok: false, error: error.message };
  return { ok: true, data };
}

/** Current stock position for one item, per warehouse (or just the one given). */
export async function getAvailability(
  businessId: string,
  itemId: string,
  warehouseId?: string,
): Promise<ContractResult<ContractAvailability[]>> {
  const licenseError = await requireLicensed(businessId);
  if (licenseError) return { ok: false, error: licenseError };

  const supabase = await createClient();
  let query = supabase
    .from("stock_levels")
    .select("warehouse_id, quantity, reserved, damaged, expired")
    .eq("business_id", businessId)
    .eq("item_id", itemId);
  if (warehouseId) query = query.eq("warehouse_id", warehouseId);
  const { data, error } = await query;
  if (error) return { ok: false, error: error.message };

  return {
    ok: true,
    data: data.map((l) => ({
      warehouseId: l.warehouse_id,
      quantity: Number(l.quantity),
      reserved: Number(l.reserved),
      available: Number(l.quantity) - Number(l.reserved) - Number(l.damaged) - Number(l.expired),
    })),
  };
}

/**
 * INT-05.2's "Inventory Substitution Recommendation" -- deterministic, not AI-guessed
 * (CLAUDE.md principle 4): a candidate is "valid" when it's in the same category as the
 * requested item (the only equivalence concept the existing catalog actually has -- no
 * new "substitutable_for" table invented for this) and has stock to offer. Excludes the
 * requested item itself and anything with zero available quantity -- a substitute with
 * nothing to give isn't a substitute. Inventory remains the source of truth: CRM only
 * ever renders what this returns, it never guesses at alternatives on its own.
 */
export async function listSubstitutes(businessId: string, itemId: string): Promise<ContractResult<ContractSubstitute[]>> {
  const licenseError = await requireLicensed(businessId);
  if (licenseError) return { ok: false, error: licenseError };

  const core = await coreClient();
  const { data: item, error: itemError } = await core.from("items").select("id, category_id").eq("business_id", businessId).eq("id", itemId).maybeSingle();
  if (itemError) return { ok: false, error: itemError.message };
  if (!item?.category_id) return { ok: true, data: [] };

  const { data: candidates, error: candidatesError } = await core
    .from("items")
    .select("id, name, selling_price")
    .eq("business_id", businessId)
    .eq("category_id", item.category_id)
    .eq("status", "active")
    .neq("id", itemId);
  if (candidatesError) return { ok: false, error: candidatesError.message };
  if (candidates.length === 0) return { ok: true, data: [] };

  const supabase = await createClient();
  const candidateIds = candidates.map((c) => c.id);
  const { data: stockLevels, error: stockError } = await supabase
    .from("stock_levels")
    .select("item_id, quantity, reserved, damaged, expired")
    .eq("business_id", businessId)
    .in("item_id", candidateIds);
  if (stockError) return { ok: false, error: stockError.message };

  const availableByItem = new Map<string, number>();
  for (const level of stockLevels) {
    const available = Number(level.quantity) - Number(level.reserved) - Number(level.damaged) - Number(level.expired);
    availableByItem.set(level.item_id, (availableByItem.get(level.item_id) ?? 0) + available);
  }

  const substitutes = candidates
    .map((c) => ({ itemId: c.id, name: c.name, sellingPrice: Number(c.selling_price), availableQuantity: Math.max(availableByItem.get(c.id) ?? 0, 0) }))
    .filter((c) => c.availableQuantity > 0)
    .sort((a, b) => b.availableQuantity - a.availableQuantity);

  return { ok: true, data: substitutes };
}

/**
 * Recent sales orders + invoices for one party (docs/design/crm-module-design.md
 * Part B, B1's Customer 360 panel) -- both compat views' own `customer_id` column is
 * `core.documents.party_id` under an inventory-friendly name (ADR-11), so a plain
 * `.eq("customer_id", partyId)` on each is exactly "this party's inventory history,"
 * no join needed. Merged and re-sorted since they're two separate views, not one table.
 */
export async function listRecentOrdersForParty(
  businessId: string,
  partyId: string,
  limit = 10,
): Promise<ContractResult<ContractOrderSummary[]>> {
  const licenseError = await requireLicensed(businessId);
  if (licenseError) return { ok: false, error: licenseError };

  const supabase = await createClient();
  const [ordersResult, invoicesResult] = await Promise.all([
    supabase
      .from("sales_orders")
      .select("id, so_number, status, total_amount, order_date")
      .eq("org_id", businessId)
      .eq("customer_id", partyId)
      .order("order_date", { ascending: false })
      .limit(limit),
    supabase
      .from("sales_invoices")
      .select("id, invoice_number, payment_status, total_amount, invoice_date")
      .eq("org_id", businessId)
      .eq("customer_id", partyId)
      .order("invoice_date", { ascending: false })
      .limit(limit),
  ]);
  if (ordersResult.error) return { ok: false, error: ordersResult.error.message };
  if (invoicesResult.error) return { ok: false, error: invoicesResult.error.message };

  const orders: ContractOrderSummary[] = ordersResult.data.map((o) => ({
    id: o.id,
    kind: "sales_order",
    number: o.so_number,
    status: o.status,
    totalAmount: Number(o.total_amount),
    orderDate: o.order_date,
  }));
  const invoices: ContractOrderSummary[] = invoicesResult.data.map((i) => ({
    id: i.id,
    kind: "invoice",
    number: i.invoice_number,
    status: i.payment_status,
    totalAmount: Number(i.total_amount),
    orderDate: i.invoice_date,
  }));

  return {
    ok: true,
    data: [...orders, ...invoices].sort((a, b) => b.orderDate.localeCompare(a.orderDate)).slice(0, limit),
  };
}

/** Open low-stock alerts (F-14, `fsm`'s own dispatcher surface: "stock.low surfaced to
 * the dispatcher") -- `inventory.alerts` rows of `type='low_stock'` and `status='open'`,
 * written by `inventory.check_stock_alerts()`'s own trigger, never by the app. */
export async function listLowStockAlerts(businessId: string): Promise<ContractResult<ContractLowStockAlert[]>> {
  const licenseError = await requireLicensed(businessId);
  if (licenseError) return { ok: false, error: licenseError };

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("alerts")
    .select("id, title, description, severity, created_at")
    .eq("business_id", businessId)
    .eq("type", "low_stock")
    .eq("status", "open")
    .order("created_at", { ascending: false });
  if (error) return { ok: false, error: error.message };

  return { ok: true, data: data.map((a) => ({ id: a.id, title: a.title, description: a.description, severity: a.severity, createdAt: a.created_at })) };
}

/**
 * FIN-6: every stocked item's position at cost, for Finance's inventory valuation report.
 *
 * Costs are masked exactly where Inventory's own screens mask them: without
 * `inventory.view_cost` the answer is `FORBIDDEN`, a normal result for the caller to say
 * so, rather than a list with the costs quietly zeroed. Both reads page through with
 * `fetchAllRows` -- a valuation that silently stopped at PostgREST's row cap would
 * understate the stock.
 */
export async function getStockValuation(businessId: string): Promise<ContractResult<ContractStockPosition[]>> {
  const licenseError = await requireLicensed(businessId);
  if (licenseError) return { ok: false, error: licenseError };
  if (!(await hasPermission(businessId, "inventory.view_cost"))) return { ok: false, error: "FORBIDDEN" };

  const supabase = await createClient();
  const core = await coreClient();
  try {
    const [levels, items] = await Promise.all([
      fetchAllRows<{ id: string; item_id: string; quantity: number | string }>((from, to) =>
        supabase.from("stock_levels").select("id, item_id, quantity").eq("business_id", businessId).order("id").range(from, to),
      ),
      fetchAllRows<{ id: string; name: string; sku: string | null; cost_price: number | string }>((from, to) =>
        core.from("items").select("id, name, sku, cost_price").eq("business_id", businessId).eq("kind", "good").order("id").range(from, to),
      ),
    ]);

    const quantityByItem = new Map<string, number>();
    for (const level of levels) quantityByItem.set(level.item_id, (quantityByItem.get(level.item_id) ?? 0) + Number(level.quantity ?? 0));

    return {
      ok: true,
      data: items
        .filter((item) => quantityByItem.has(item.id))
        .map((item) => ({
          itemId: item.id,
          name: item.name,
          sku: item.sku,
          quantity: quantityByItem.get(item.id) ?? 0,
          unitCost: Number(item.cost_price ?? 0),
        })),
    };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "Could not read stock." };
  }
}

/**
 * Find-or-create/update a `core.items` row -- core-owned, cross-module data (its own
 * `kind` column already spans 'good'/'service'/'labour'/'part'/'expense', not just
 * inventory's own products), so this is the sanctioned write path for another module to
 * register or update one, matching mechanism 2 rather than writing to `core.items`
 * directly from outside its owning module. Goes straight to `core.items`, not the
 * `inventory.products` compat view -- that view's own INSTEAD OF trigger hardcodes
 * `kind = 'good'`, so it can't be reused for a 'part'/'service'/etc row.
 */
export async function upsertItem(businessId: string, input: UpsertItemInput): Promise<ContractResult<{ id: string }>> {
  const licenseError = await requireLicensed(businessId);
  if (licenseError) return { ok: false, error: licenseError };
  if (!input.name.trim()) return { ok: false, error: "INVALID_INPUT" };

  const supabase = await coreClient();
  const kind = input.kind ?? "good";
  const itemPayload = {
    business_id: businessId,
    kind,
    sku: input.sku ?? null,
    name: input.name,
    description: input.description ?? null,
    unit: input.unit ?? "pcs",
    hsn_code: input.hsnCode ?? null,
    tax_rate: input.taxRate ?? 18,
    cost_price: input.costPrice ?? 0,
    selling_price: input.sellingPrice ?? 0,
  };

  let itemId = input.id;
  if (itemId) {
    const { error } = await supabase.from("items").update(itemPayload).eq("id", itemId).eq("business_id", businessId);
    if (error) return { ok: false, error: error.message };
  } else if (input.sku) {
    const { data: existing, error: findError } = await supabase
      .from("items")
      .select("id")
      .eq("business_id", businessId)
      .eq("sku", input.sku)
      .maybeSingle();
    if (findError) return { ok: false, error: findError.message };
    if (existing) {
      itemId = existing.id;
      const { error } = await supabase.from("items").update(itemPayload).eq("id", itemId);
      if (error) return { ok: false, error: error.message };
    } else {
      const { data, error } = await supabase.from("items").insert(itemPayload).select("id").single();
      if (error) return { ok: false, error: error.message };
      itemId = data.id;
    }
  } else {
    const { data, error } = await supabase.from("items").insert(itemPayload).select("id").single();
    if (error) return { ok: false, error: error.message };
    itemId = data.id;
  }

  if (kind === "good") {
    const { error } = await supabase.from("item_inventory_attrs").upsert(
      {
        item_id: itemId,
        business_id: businessId,
        reorder_point: input.reorderPoint ?? 0,
        reorder_quantity: input.reorderQuantity ?? 0,
        barcode: input.barcode ?? null,
      },
      { onConflict: "item_id" },
    );
    if (error) return { ok: false, error: error.message };
  }

  return { ok: true, data: { id: itemId! } };
}

type ContractMovementType = "reserve" | "unreserve" | "outbound";

async function adjustStock(
  businessId: string,
  itemId: string,
  warehouseId: string,
  movementType: ContractMovementType,
  quantity: number,
  reference?: string,
): Promise<ContractResult<{ movementId: string }>> {
  const licenseError = await requireLicensed(businessId);
  if (licenseError) return { ok: false, error: licenseError };
  if (!Number.isFinite(quantity) || quantity <= 0) return { ok: false, error: "INVALID_INPUT" };

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("adjust_stock_for_contract", {
    _business_id: businessId,
    _item_id: itemId,
    _warehouse_id: warehouseId,
    _movement_type: movementType,
    _quantity: quantity,
    _reference: reference ?? null,
  });
  if (error) return { ok: false, error: error.message };

  // Fire-and-forget signal for any other module watching stock change (mechanism 3) --
  // this call already answered its own caller synchronously above; publishing on top
  // lets a third party react asynchronously without this function waiting on it. The
  // registered handler (events/handlers.ts) writes it into the same audit trail
  // stock.adjusted (the DB-trigger path for manual adjustments) already appears in.
  await publish({
    businessId,
    type: "inventory.stock.contract_adjusted",
    payload: { itemId, warehouseId, quantity, movementType, reference: reference ?? null },
  });

  return { ok: true, data: { movementId: data as string } };
}

/** Reserves stock for an item at a warehouse (e.g. another module holding stock for a
 * job/order it's fulfilling) -- rejected if not enough is currently available. */
export function reserveStock(
  businessId: string,
  itemId: string,
  warehouseId: string,
  quantity: number,
  reference?: string,
): Promise<ContractResult<{ movementId: string }>> {
  return adjustStock(businessId, itemId, warehouseId, "reserve", quantity, reference);
}

export type ContractReservation = { itemId: string; warehouseId: string; quantity: number };

/** What a reference (a job, an order) still holds reserved, by item and warehouse. */
export async function listReservations(businessId: string, reference: string): Promise<ContractResult<ContractReservation[]>> {
  const licenseError = await requireLicensed(businessId);
  if (licenseError) return { ok: false, error: licenseError };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("reserved_for_reference", { _business_id: businessId, _reference: reference });
  if (error) return { ok: false, error: error.message };
  return {
    ok: true,
    data: ((data ?? []) as { item_id: string; warehouse_id: string; quantity: number | string }[]).map((r) => ({
      itemId: r.item_id,
      warehouseId: r.warehouse_id,
      quantity: Number(r.quantity),
    })),
  };
}

/** Releases a previously reserved quantity back to available -- rejected if it would
 * release more than is currently reserved, or more than the reference itself reserved. */
export function releaseStock(
  businessId: string,
  itemId: string,
  warehouseId: string,
  quantity: number,
  reference?: string,
): Promise<ContractResult<{ movementId: string }>> {
  return adjustStock(businessId, itemId, warehouseId, "unreserve", quantity, reference);
}

/**
 * A short plain-language snapshot of this business's inventory position -- what the AI
 * assistant (module-discovery's chat) grounds itself in when the founder is looking at
 * Inventory, or has opted into "consult all modules" for a cross-module answer. Reuses
 * the same getDashboardSummary() the Inventory dashboard page itself renders from,
 * rather than a second parallel aggregation -- one read model, two presentations (a UI
 * dashboard here, a paragraph of text there). `canViewCost` is always false here: the
 * chat prompt is not the place to leak cost/margin data to a model call regardless of
 * the asking user's own permissions.
 */
export async function getChatContextSummary(businessId: string): Promise<ContractResult<string>> {
  const licenseError = await requireLicensed(businessId);
  if (licenseError) return { ok: false, error: licenseError };

  const summary = await getDashboardSummary(businessId, false);
  const lines = [
    `Inventory: ${num.format(summary.productCount)} products, ${num.format(summary.available)} units available.`,
    summary.stockout > 0 || summary.low > 0
      ? `${num.format(summary.stockout)} out of stock, ${num.format(summary.low)} below reorder point.`
      : "Stock levels are healthy across the board.",
    summary.pendingPurchases > 0
      ? `${num.format(summary.pendingPurchases)} pending purchase order(s)${summary.overduePOs.length > 0 ? `, ${num.format(summary.overduePOs.length)} overdue` : ""}.`
      : "No pending purchase orders.",
    `Sales today: ${inr.format(summary.salesTodayTotal)}.`,
  ];
  return { ok: true, data: lines.join(" ") };
}

/**
 * Topbar alert-bell entries for this business's inventory position (item #13 of a UX
 * pass: "expand the notification feature... to all modules" -- the bell previously only
 * ever showed discovery-derived alerts). Reuses the same getDashboardSummary() every
 * other inventory-facing summary here does; `ShellAlert` is core-owned (packages/core/
 * src/components/shell/types.ts) specifically so a module can produce these without
 * depending on module-discovery, which owns the bell's caller but not the alert shape
 * itself.
 */
export async function getAlerts(businessId: string): Promise<ContractResult<ShellAlert[]>> {
  const licenseError = await requireLicensed(businessId);
  if (licenseError) return { ok: false, error: licenseError };

  const summary = await getDashboardSummary(businessId, false);
  const basePath = `/${await resolveBusinessSlugById(businessId)}/inventory`;
  const alerts: Omit<ShellAlert, "businessId">[] = [];

  if (summary.stockout > 0) {
    alerts.push({
      id: `inventory-stockout-${businessId}`,
      severity: "warning",
      message: `${num.format(summary.stockout)} product${summary.stockout === 1 ? "" : "s"} out of stock.`,
      href: `${basePath}/dashboard`,
    });
  } else if (summary.low > 0) {
    alerts.push({
      id: `inventory-low-${businessId}`,
      severity: "info",
      message: `${num.format(summary.low)} product${summary.low === 1 ? "" : "s"} below reorder point.`,
      href: `${basePath}/dashboard`,
    });
  }

  if (summary.overduePOs.length > 0) {
    alerts.push({
      id: `inventory-overdue-po-${businessId}`,
      severity: "warning",
      message: `${num.format(summary.overduePOs.length)} purchase order${summary.overduePOs.length === 1 ? "" : "s"} overdue.`,
      href: `${basePath}/purchase-orders`,
    });
  }

  // The open-alert rows inventory's own alert engine already maintains (real-time
  // low-stock/stockout triggers, not just this snapshot's own thresholds) -- capped
  // so a business with many open alerts doesn't flood the shared bell.
  for (const a of summary.alerts.slice(0, 3)) {
    alerts.push({
      id: `inventory-alert-${a.id}`,
      severity: a.severity === "critical" ? "warning" : "info",
      message: a.title,
      href: `${basePath}/alerts`,
    });
  }

  return { ok: true, data: alerts.map((a) => ({ ...a, businessId })) };
}

/** Permanently consumes on-hand stock (e.g. parts used on a completed job) -- rejected
 * if not enough is currently available. What the same reference had reserved is used first,
 * in the same step. */
export function consumeStock(
  businessId: string,
  itemId: string,
  warehouseId: string,
  quantity: number,
  reference?: string,
): Promise<ContractResult<{ movementId: string }>> {
  return adjustStock(businessId, itemId, warehouseId, "outbound", quantity, reference);
}

/**
 * INT-02.2's "Create Inventory Fulfillment/Reservation Request" -- reuses
 * `createSalesOrder()` (the same authoritative, GST-computing mutation the Sales Orders
 * page itself calls) rather than a second, parallel "fulfillment request" concept ("no
 * duplicate business masters"): a sales order already *is* Inventory's own answer to
 * "commit to shipping N units of X to a customer." `inventory.customers` (the compat
 * view `createSalesOrder()` queries for GST state) is an inner join on
 * `core.party_roles.role = 'customer'` -- `addPartyRole()` is idempotent (upsert,
 * ignoreDuplicates), so calling it here every time is always safe, never a second row.
 * The first active warehouse is used when the caller doesn't have a location concept of
 * its own to offer (CRM doesn't) -- same fallback `module-fsm`'s own
 * `inventory-integration/mutations.ts#firstActiveWarehouseId()` already established for
 * an identical reason.
 */
export async function createFulfillmentRequest(businessId: string, input: CreateFulfillmentRequestInput): Promise<ContractResult<{ fulfillmentRequestId: string }>> {
  const licenseError = await requireLicensed(businessId);
  if (licenseError) return { ok: false, error: licenseError };
  if (input.lineItems.length === 0) return { ok: false, error: "INVALID_INPUT" };

  const supabase = await createClient();
  const { data: warehouses, error: warehousesError } = await supabase.from("warehouses").select("id").eq("business_id", businessId).eq("is_active", true).order("name").limit(1);
  if (warehousesError) return { ok: false, error: warehousesError.message };
  const warehouse = warehouses[0];
  if (!warehouse) return { ok: false, error: "NOT_FOUND" };

  const core = await coreClient();
  const itemIds = input.lineItems.map((l) => l.itemId);
  const { data: items, error: itemsError } = await core.from("items").select("id, selling_price, tax_rate").in("id", itemIds);
  if (itemsError) return { ok: false, error: itemsError.message };
  const itemById = new Map(items.map((i) => [i.id, i]));

  try {
    await addPartyRole(businessId, input.partyId, "customer");
    const salesOrder = await createSalesOrder(businessId, {
      customer_id: input.partyId,
      warehouse_id: warehouse.id,
      expected_fulfillment_date: input.requiredDate ?? null,
      notes: input.notes ?? null,
      lines: input.lineItems.map((line) => {
        const item = itemById.get(line.itemId);
        return { product_id: line.itemId, quantity: line.quantity, unit_price: item?.selling_price ?? 0, tax_rate: item?.tax_rate ?? 0 };
      }),
    });
    return { ok: true, data: { fulfillmentRequestId: salesOrder.id } };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

/** INT-02.3's "Inventory Commitment State" projection -- read live off the sales order
 * `createFulfillmentRequest()` created, never cached by the caller ("no duplicated
 * quote master" discipline, same as `getFsmQuoteStatus()`'s own doc comment). */
export async function getFulfillmentStatus(businessId: string, fulfillmentRequestId: string): Promise<ContractResult<FulfillmentStatus>> {
  const licenseError = await requireLicensed(businessId);
  if (licenseError) return { ok: false, error: licenseError };

  const supabase = await createClient();
  const { data: salesOrder, error } = await supabase
    .from("sales_orders")
    .select("id, status, total_amount, warehouse_id, updated_at")
    .eq("org_id", businessId)
    .eq("id", fulfillmentRequestId)
    .maybeSingle();
  if (error) return { ok: false, error: error.message };
  if (!salesOrder) return { ok: false, error: "NOT_FOUND" };

  return {
    ok: true,
    data: {
      fulfillmentRequestId: salesOrder.id,
      status: salesOrder.status,
      totalAmount: Number(salesOrder.total_amount),
      warehouseId: salesOrder.warehouse_id,
      updatedAt: salesOrder.updated_at,
    },
  };
}
