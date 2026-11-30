-- Seed the multiplication and division practice-kind flags, disabled, so each
-- shows on /admin/feature-flags (0151's shape). OR IGNORE leaves a row that
-- exists (and its `enabled`) exactly as it is. Nothing reads them yet: their
-- kinds come in later pull requests.
INSERT OR IGNORE INTO `feature_flags` (`key`, `enabled`, `config`, `description`, `created_at`, `updated_at`) VALUES
  ('practice_kinds.times_tables', 0, NULL, 'Times tables: quick times-table facts on a keypad, from the 2s to the 9s', strftime('%s', 'now'), strftime('%s', 'now')),
  ('practice_kinds.multiply', 0, NULL, 'Multiply: multiplication on the abacus, the way soroban schools teach it', strftime('%s', 'now'), strftime('%s', 'now')),
  ('practice_kinds.divide', 0, NULL, 'Divide: division on the abacus, with remainders', strftime('%s', 'now'), strftime('%s', 'now'));
