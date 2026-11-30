-- Seed the next practice-kind flags, disabled, so each shows on
-- /admin/feature-flags (0151's shape). OR IGNORE leaves a row that exists
-- (and its `enabled`) exactly as it is. Nothing reads either flag yet.
INSERT OR IGNORE INTO `feature_flags` (`key`, `enabled`, `config`, `description`, `created_at`, `updated_at`) VALUES
  ('practice_kinds.counting_by', 0, NULL, 'Counting by: the kid counts on the abacus by a step, checking in along the way', strftime('%s', 'now'), strftime('%s', 'now')),
  ('practice_kinds.number_size', 0, '{"stretchShare":0.2,"minTerms":5}', 'Number size: wider numbers in Abacus, Visualize and Linear as the kid is ready', strftime('%s', 'now'), strftime('%s', 'now'));
