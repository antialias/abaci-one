-- Seed the practice-kind flags (practice-kinds K7 to K10), disabled, so each
-- shows on /admin/feature-flags. OR IGNORE leaves a row that exists (and its
-- `enabled`) exactly as it is.
INSERT OR IGNORE INTO `feature_flags` (`key`, `enabled`, `description`, `created_at`, `updated_at`) VALUES
  ('practice_kinds.read_abacus', 0, 'Read the abacus: a practice kind where the kid reads a number set on a drawn abacus', strftime('%s', 'now'), strftime('%s', 'now')),
  ('practice_kinds.flash_anzan', 0, 'Flash: numbers flash one at a time and the kid types the total', strftime('%s', 'now'), strftime('%s', 'now')),
  ('practice_kinds.friends', 0, 'Friends of 5 and 10: quick-fire facts of what makes 5 or 10', strftime('%s', 'now'), strftime('%s', 'now')),
  ('practice_kinds.listening', 0, 'Listening: numbers are spoken one at a time and the kid types the total', strftime('%s', 'now'), strftime('%s', 'now'));
