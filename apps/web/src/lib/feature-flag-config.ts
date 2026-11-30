/**
 * A stored flag's `config` column as the flag's readers see it: parsed JSON,
 * the raw text when it is not JSON, null when empty. A leaf, so a reader
 * that is not `feature-flags.ts` (the standing readout's flags) parses the
 * same way without loading that module's Redis client.
 */
export function parseFlagConfig(raw: string | null): unknown {
  if (!raw) return null
  try {
    return JSON.parse(raw)
  } catch {
    return raw
  }
}
