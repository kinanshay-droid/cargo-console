-- Custom warehouse categories: stored as "custom:<name>" in
-- warehouse_items.category, alongside the built-in keys.
ALTER TABLE public.warehouse_items DROP CONSTRAINT warehouse_items_category_check;
ALTER TABLE public.warehouse_items ADD CONSTRAINT warehouse_items_category_check
  CHECK (
    category IN ('packaging', 'equipment', 'boxes', 'boxes_refurbished', 'loggers')
    OR (category LIKE 'custom:%' AND char_length(category) BETWEEN 8 AND 47)
  );
