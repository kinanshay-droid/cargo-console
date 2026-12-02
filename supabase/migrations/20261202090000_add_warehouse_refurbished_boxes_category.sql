-- Adds a "boxes_refurbished" category (מארזים מחודשים). The existing
-- 'boxes' category is now labeled "מארזים חדשים" in the UI; no data moves.
ALTER TABLE public.warehouse_items DROP CONSTRAINT warehouse_items_category_check;
ALTER TABLE public.warehouse_items ADD CONSTRAINT warehouse_items_category_check
  CHECK (category IN ('packaging', 'equipment', 'boxes', 'boxes_refurbished', 'loggers'));
