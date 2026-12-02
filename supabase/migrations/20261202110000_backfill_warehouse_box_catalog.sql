-- Quote/shipment packaging pickers now read each organization's own warehouse
-- boxes (dimensions, weight, temperature series) instead of a built-in
-- CoolGuard/BioTherm list. This backfills the previously seeded catalog boxes
-- with their published dimensions/weights and the series they used to be
-- offered for, so existing organizations keep their lists. Only rows with no
-- dimensions and no temperature series are touched (manual edits are kept).
-- Dimensions in cm, weight in kg.
UPDATE public.warehouse_items wi
SET ext_length_cm = v.el, ext_width_cm = v.ew, ext_height_cm = v.eh,
    int_length_cm = v.il, int_width_cm = v.iw, int_height_cm = v.ih,
    weight_kg = v.w,
    temp_series = v.series
FROM (VALUES
  ('CoolGuard Advance 96L', 45.7, 45.7, 45.7, 63.6, 63.0, 63.0, 38.0, ARRAY['cryogenic','frozen','chilled','ambient']),
  ('CoolGuard Advance 56L', 38.1, 38.1, 38.1, 55.8, 55.2, 55.2, 27.0, ARRAY['cryogenic','frozen','chilled','ambient']),
  ('CoolGuard Advance 28L', 30.5, 29.7, 29.7, 47.0, 46.0, 46.0, 18.0, ARRAY['cryogenic','frozen','chilled','ambient']),
  ('CoolGuard Advance 12L', 23.0, 23.0, 23.0, 40.5, 39.5, 39.5, 13.0, ARRAY['cryogenic','frozen','chilled','ambient']),
  ('CoolGuard Advance 4L', 15.2, 15.2, 15.2, 31.2, 31.0, 31.0, 6.0, ARRAY['cryogenic','frozen','chilled','ambient']),
  ('BioTherm 7', 30.8, 30.8, 31.0, NULL, NULL, NULL, 1.0, ARRAY['deepFrozen']),
  ('BioTherm 14', 38.5, 38.0, 39.5, NULL, NULL, NULL, 1.7, ARRAY['deepFrozen']),
  ('BioTherm 15', 40.3, 39.6, 41.6, NULL, NULL, NULL, 1.9, ARRAY['deepFrozen']),
  ('BioTherm 30', 46.5, 45.8, 47.8, NULL, NULL, NULL, 2.5, ARRAY['deepFrozen'])
) AS v(name, el, ew, eh, il, iw, ih, w, series)
WHERE wi.name = v.name
  AND wi.category IN ('boxes', 'boxes_refurbished')
  AND wi.ext_length_cm IS NULL
  AND wi.temp_series = '{}';
