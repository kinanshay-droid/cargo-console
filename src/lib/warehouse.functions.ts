import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

// Warehouse module: inventory of packaging materials (boxes, coolants, data
// loggers, etc.) and equipment used while building temperature-controlled
// shipment packages. See supabase/migrations/20260827090000_add_warehouse.sql
// — quantity_on_hand is never written directly; every change goes through a
// warehouse_movements row (append-only audit log), and a DB trigger keeps
// the running total in sync. Any org member can view/adjust stock (this is
// day-to-day operational data, not admin-gated like admin.functions.ts).

// "boxes" = new CoolGuard/BioTherm packaging models (UI: מארזים חדשים);
// "boxes_refurbished" = refurbished units of those (מארזים מחודשים); both are
// the packaging models themselves (matched by
// name to a case's box type — see packaging-checklist-dialog.tsx);
// "loggers" = temperature recorder devices (Tive/Sensitech/ELPRO/etc., same
// catalog as TEMP_LOGGERS in new-quote-dialog.tsx); "packaging" covers other
// consumables (tape, absorbent, void fill...); "equipment" is anything else
// reusable.
export type BuiltinWarehouseCategory =
  "packaging" | "equipment" | "boxes" | "boxes_refurbished" | "loggers";
// Custom categories are stored as "custom:<name>".
export type WarehouseCategory = BuiltinWarehouseCategory | `custom:${string}`;

const WAREHOUSE_CATEGORIES: BuiltinWarehouseCategory[] = [
  "packaging",
  "equipment",
  "boxes",
  "boxes_refurbished",
  "loggers",
];

function isValidCategory(value: string): value is WarehouseCategory {
  return (
    (WAREHOUSE_CATEGORIES as string[]).includes(value) ||
    (value.startsWith("custom:") && value.length > 7 && value.length <= 46)
  );
}

function normalizeCategory(value: string): WarehouseCategory {
  return isValidCategory(value) ? (value as WarehouseCategory) : "packaging";
}

// Same 3-currency set used for quote pricing items (see ItemCurrency in
// dashboard.quotes.$id.edit.tsx) — kept as its own small union here rather
// than importing that route file into a server-functions module.
export type WarehouseCurrency = "USD" | "EUR" | "ILS";
const WAREHOUSE_CURRENCIES: WarehouseCurrency[] = ["USD", "EUR", "ILS"];

function normalizeCurrency(value: string): WarehouseCurrency {
  return (WAREHOUSE_CURRENCIES as string[]).includes(value) ? (value as WarehouseCurrency) : "ILS";
}

const ITEM_COLUMNS =
  "id, name, category, sku, unit, quantity_on_hand, min_threshold, expiry_date, unit_cost, unit_cost_currency, notes, active, created_at, updated_at, ext_length_cm, ext_width_cm, ext_height_cm, int_length_cm, int_width_cm, int_height_cm, weight_kg, temp_series, product_sheets, sale_price, sale_price_currency";

export type ProductSheet = { path: string; name: string; description?: string };

export type BoxDimensions = { length: number | null; width: number | null; height: number | null };

export type WarehouseItem = {
  id: string;
  name: string;
  category: WarehouseCategory;
  sku: string | null;
  unit: string;
  quantityOnHand: number;
  minThreshold: number | null;
  expiryDate: string | null;
  unitCost: number | null;
  unitCostCurrency: WarehouseCurrency;
  salePrice: number | null;
  salePriceCurrency: WarehouseCurrency;
  notes: string | null;
  active: boolean;
  createdAt: string;
  updatedAt: string;
  externalDims: BoxDimensions;
  internalDims: BoxDimensions;
  weightKg: number | null;
  tempSeries: string[];
  productSheets: ProductSheet[];
};

export type WarehouseMovement = {
  id: string;
  itemId: string;
  delta: number;
  reason: string;
  caseId: string | null;
  movementDate: string;
  createdBy: string;
  createdAt: string;
};

function toWarehouseItem(row: {
  id: string;
  name: string;
  category: string;
  sku: string | null;
  unit: string;
  quantity_on_hand: number;
  min_threshold: number | null;
  expiry_date: string | null;
  unit_cost: number | null;
  unit_cost_currency: string;
  sale_price: number | null;
  sale_price_currency: string;
  notes: string | null;
  active: boolean;
  created_at: string;
  updated_at: string;
  ext_length_cm: number | null;
  ext_width_cm: number | null;
  ext_height_cm: number | null;
  int_length_cm: number | null;
  int_width_cm: number | null;
  int_height_cm: number | null;
  weight_kg: number | null;
  temp_series: string[];
  product_sheets: unknown;
}): WarehouseItem {
  return {
    id: row.id,
    name: row.name,
    category: normalizeCategory(row.category),
    sku: row.sku,
    unit: row.unit,
    quantityOnHand: row.quantity_on_hand,
    minThreshold: row.min_threshold,
    expiryDate: row.expiry_date,
    unitCost: row.unit_cost,
    unitCostCurrency: normalizeCurrency(row.unit_cost_currency),
    salePrice: row.sale_price,
    salePriceCurrency: normalizeCurrency(row.sale_price_currency),
    notes: row.notes,
    active: row.active,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    externalDims: {
      length: row.ext_length_cm,
      width: row.ext_width_cm,
      height: row.ext_height_cm,
    },
    internalDims: {
      length: row.int_length_cm,
      width: row.int_width_cm,
      height: row.int_height_cm,
    },
    weightKg: row.weight_kg,
    tempSeries: row.temp_series ?? [],
    productSheets: Array.isArray(row.product_sheets)
      ? (row.product_sheets as ProductSheet[]).filter((x) => x && typeof x.path === "string")
      : [],
  };
}

export const listWarehouseItems = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data, error } = await context.supabase
      .from("warehouse_items")
      .select(ITEM_COLUMNS)
      .order("name", { ascending: true });
    if (error) throw new Error(error.message);
    return (data ?? []).map(toWarehouseItem);
  });

export const createWarehouseItem = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    (input: {
      name: string;
      category: WarehouseCategory;
      sku?: string | null;
      unit?: string;
      quantityOnHand?: number;
      minThreshold?: number | null;
      expiryDate?: string | null;
      unitCost?: number | null;
      unitCostCurrency?: WarehouseCurrency;
      salePrice?: number | null;
      salePriceCurrency?: WarehouseCurrency;
      notes?: string | null;
      externalDims?: BoxDimensions | null;
      internalDims?: BoxDimensions | null;
      weightKg?: number | null;
      tempSeries?: string[];
      productSheets?: ProductSheet[];
    }) => {
      if (!input?.name?.trim()) throw new Error("name is required");
      if (!isValidCategory(input.category)) {
        throw new Error("קטגוריה לא תקינה (שם עד 39 תווים)");
      }
      return input;
    },
  )
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const { data: profile, error: profileErr } = await supabase
      .from("profiles")
      .select("organization_id")
      .eq("id", userId)
      .maybeSingle();
    if (profileErr) throw new Error(profileErr.message);
    if (!profile?.organization_id) throw new Error("User has no organization");

    const { data: row, error } = await supabase
      .from("warehouse_items")
      .insert({
        organization_id: profile.organization_id,
        created_by: userId,
        name: data.name.trim(),
        category: data.category,
        sku: data.sku?.trim() || null,
        unit: data.unit?.trim() || "יח׳",
        notes: data.notes?.trim() || null,
        min_threshold: data.minThreshold ?? null,
        expiry_date: data.expiryDate || null,
        unit_cost: data.unitCost ?? null,
        unit_cost_currency: data.unitCostCurrency ?? "ILS",
        sale_price: data.salePrice ?? null,
        sale_price_currency: data.salePriceCurrency ?? "ILS",
        ext_length_cm: data.externalDims?.length ?? null,
        ext_width_cm: data.externalDims?.width ?? null,
        ext_height_cm: data.externalDims?.height ?? null,
        int_length_cm: data.internalDims?.length ?? null,
        int_width_cm: data.internalDims?.width ?? null,
        int_height_cm: data.internalDims?.height ?? null,
        weight_kg: data.weightKg ?? null,
        temp_series: data.tempSeries ?? [],
        product_sheets: data.productSheets ?? [],
      })
      .select(ITEM_COLUMNS)
      .single();
    if (error) throw new Error(error.message);

    // Initial stock, if given, goes through the movement log like any other
    // change so the audit trail is complete from day one.
    if (data.quantityOnHand && data.quantityOnHand !== 0) {
      const { error: moveErr } = await supabase.from("warehouse_movements").insert({
        organization_id: profile.organization_id,
        item_id: row.id,
        delta: data.quantityOnHand,
        reason: "מלאי פתיחה",
        created_by: userId,
      });
      if (moveErr) throw new Error(moveErr.message);
      row.quantity_on_hand = data.quantityOnHand;
    }

    return toWarehouseItem(row);
  });

export const updateWarehouseItem = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    (input: {
      id: string;
      name?: string;
      category?: WarehouseCategory;
      sku?: string | null;
      unit?: string;
      minThreshold?: number | null;
      expiryDate?: string | null;
      unitCost?: number | null;
      unitCostCurrency?: WarehouseCurrency;
      salePrice?: number | null;
      salePriceCurrency?: WarehouseCurrency;
      notes?: string | null;
      externalDims?: BoxDimensions | null;
      internalDims?: BoxDimensions | null;
      weightKg?: number | null;
      tempSeries?: string[];
      productSheets?: ProductSheet[];
    }) => {
      if (!input?.id) throw new Error("id is required");
      return input;
    },
  )
  .handler(async ({ data, context }) => {
    const { supabase } = context;
    const patch: Record<string, unknown> = {};
    if (data.name !== undefined) patch.name = data.name.trim();
    if (data.category !== undefined) patch.category = data.category;
    if (data.sku !== undefined) patch.sku = data.sku?.trim() || null;
    if (data.unit !== undefined) patch.unit = data.unit.trim() || "יח׳";
    if (data.minThreshold !== undefined) patch.min_threshold = data.minThreshold;
    if (data.expiryDate !== undefined) patch.expiry_date = data.expiryDate || null;
    if (data.unitCost !== undefined) patch.unit_cost = data.unitCost;
    if (data.unitCostCurrency !== undefined) patch.unit_cost_currency = data.unitCostCurrency;
    if (data.salePrice !== undefined) patch.sale_price = data.salePrice;
    if (data.salePriceCurrency !== undefined) patch.sale_price_currency = data.salePriceCurrency;
    if (data.notes !== undefined) patch.notes = data.notes?.trim() || null;
    if (data.externalDims !== undefined) {
      patch.ext_length_cm = data.externalDims?.length ?? null;
      patch.ext_width_cm = data.externalDims?.width ?? null;
      patch.ext_height_cm = data.externalDims?.height ?? null;
    }
    if (data.internalDims !== undefined) {
      patch.int_length_cm = data.internalDims?.length ?? null;
      patch.int_width_cm = data.internalDims?.width ?? null;
      patch.int_height_cm = data.internalDims?.height ?? null;
    }
    if (data.weightKg !== undefined) patch.weight_kg = data.weightKg;
    if (data.tempSeries !== undefined) patch.temp_series = data.tempSeries;
    if (data.productSheets !== undefined) patch.product_sheets = data.productSheets;

    const { data: row, error } = await supabase
      .from("warehouse_items")
      .update(patch as never)
      .eq("id", data.id)
      .select(ITEM_COLUMNS)
      .single();
    if (error) throw new Error(error.message);
    return toWarehouseItem(row);
  });

export const setWarehouseItemActive = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { id: string; active: boolean }) => {
    if (!input?.id) throw new Error("id is required");
    if (typeof input.active !== "boolean") throw new Error("active must be a boolean");
    return input;
  })
  .handler(async ({ data, context }) => {
    const { error } = await context.supabase
      .from("warehouse_items")
      .update({ active: data.active })
      .eq("id", data.id);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

// Records a stock movement (positive = received, negative = consumed).
// quantity_on_hand updates via a DB trigger, not here — see the migration.
export const adjustWarehouseStock = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    (input: {
      itemId: string;
      delta: number;
      reason: string;
      caseId?: string | null;
      movementDate?: string;
    }) => {
      if (!input?.itemId) throw new Error("itemId is required");
      if (typeof input.delta !== "number" || input.delta === 0) {
        throw new Error("delta must be a non-zero number");
      }
      if (!input?.reason?.trim()) throw new Error("reason is required");
      return input;
    },
  )
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const { data: item, error: itemErr } = await supabase
      .from("warehouse_items")
      .select("id, organization_id")
      .eq("id", data.itemId)
      .maybeSingle();
    if (itemErr) throw new Error(itemErr.message);
    if (!item) throw new Error("Item not found");

    const { error } = await supabase.from("warehouse_movements").insert({
      organization_id: item.organization_id,
      item_id: data.itemId,
      delta: data.delta,
      reason: data.reason.trim(),
      case_id: data.caseId ?? null,
      movement_date: data.movementDate || new Date().toISOString().slice(0, 10),
      created_by: userId,
    });
    if (error) throw new Error(error.message);

    const { data: updated, error: reloadErr } = await supabase
      .from("warehouse_items")
      .select(ITEM_COLUMNS)
      .eq("id", data.itemId)
      .single();
    if (reloadErr) throw new Error(reloadErr.message);
    return toWarehouseItem(updated);
  });

export const listWarehouseMovements = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { itemId: string }) => {
    if (!input?.itemId) throw new Error("itemId is required");
    return input;
  })
  .handler(async ({ data, context }) => {
    const { data: rows, error } = await context.supabase
      .from("warehouse_movements")
      .select("id, item_id, delta, reason, case_id, movement_date, created_by, created_at")
      .eq("item_id", data.itemId)
      .order("created_at", { ascending: false })
      .limit(50);
    if (error) throw new Error(error.message);
    return (rows ?? []).map<WarehouseMovement>((r) => ({
      id: r.id,
      itemId: r.item_id,
      delta: r.delta,
      reason: r.reason,
      caseId: r.case_id,
      movementDate: r.movement_date,
      createdBy: r.created_by,
      createdAt: r.created_at,
    }));
  });

// Cross-item movement, with the item's own name/category/unit joined in —
// used by the "activity during period" flavor of the warehouse report (see
// buildWarehouseMovementsReportHtml in dashboard.warehouse.tsx) where each
// row needs to be labeled and grouped without a second round trip per item.
export type WarehouseMovementWithItem = {
  id: string;
  itemId: string;
  itemName: string;
  category: WarehouseCategory;
  unit: string;
  delta: number;
  reason: string;
  movementDate: string;
};

// Cross-item movements within a date range (inclusive), for the "activity
// during period" flavor of the warehouse report.
export const listWarehouseMovementsInRange = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { from: string; to: string }) => {
    if (!input?.from || !input?.to) throw new Error("from/to are required");
    return input;
  })
  .handler(async ({ data, context }) => {
    const { data: rows, error } = await context.supabase
      .from("warehouse_movements")
      .select(
        "id, item_id, delta, reason, case_id, movement_date, created_by, created_at, warehouse_items(name, category, unit)",
      )
      .gte("movement_date", data.from)
      .lte("movement_date", data.to)
      .order("movement_date", { ascending: true });
    if (error) throw new Error(error.message);
    return (rows ?? []).map<WarehouseMovementWithItem>((r) => {
      const item = Array.isArray(r.warehouse_items) ? r.warehouse_items[0] : r.warehouse_items;
      return {
        id: r.id as string,
        itemId: r.item_id as string,
        itemName: (item?.name as string | undefined) ?? "—",
        category: normalizeCategory((item?.category as string | undefined) ?? "packaging"),
        unit: (item?.unit as string | undefined) ?? "יח׳",
        delta: r.delta as number,
        reason: r.reason as string,
        movementDate: r.movement_date as string,
      };
    });
  });
