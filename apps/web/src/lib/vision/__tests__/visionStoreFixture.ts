/**
 * Fixture for tests that need real session rows and a real models folder.
 *
 * Each test file first gives itself a database of its own, then lets the
 * real '@/db' through (test setup mocks it globally):
 *
 *   vi.hoisted(() => {
 *     process.env.DATABASE_URL = `file:${process.env.TMPDIR ?? '/tmp'}/<name>-${process.pid}.db`
 *   })
 *   vi.unmock('@/db')
 *
 * setUpStore migrates it with the repo's ensureTestSchema, empties the
 * sessions table and points process.cwd() at a temp models folder.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { vi } from 'vitest'
import { db } from '@/db'
import { visionTrainingSessions } from '@/db/schema/vision-training-sessions'
import { ensureTestSchema } from '@/lib/auth/__tests__/setupTestDb'

export const MODEL_JSON = JSON.stringify({
  format: 'graph-model',
  weightsManifest: [{ paths: ['group1-shard1of1.bin'], weights: [] }],
})

export interface StoreFixture {
  models: string
  makeModel(type: string, id: string): string
  cleanup(): void
}

/** A temp app folder with data/vision-training/models; process.cwd() points at it. */
export async function setUpStore(): Promise<StoreFixture> {
  // Migrate with the real cwd (drizzle reads ./drizzle), then point cwd away
  await ensureTestSchema()
  await db.delete(visionTrainingSessions)
  const root = mkdtempSync(join(tmpdir(), 'vision-store-'))
  const models = join(root, 'app', 'data', 'vision-training', 'models')
  mkdirSync(models, { recursive: true })
  vi.spyOn(process, 'cwd').mockReturnValue(join(root, 'app'))
  return {
    models,
    makeModel(type, id) {
      const dir = join(models, type, id)
      mkdirSync(join(dir, 'heldout'), { recursive: true })
      writeFileSync(join(dir, 'model.json'), MODEL_JSON)
      writeFileSync(join(dir, 'group1-shard1of1.bin'), Buffer.from([1, 2, 3]))
      writeFileSync(join(dir, 'heldout', 'split.json'), '{}')
      return dir
    },
    cleanup() {
      vi.restoreAllMocks()
      rmSync(root, { recursive: true, force: true })
    },
  }
}

/** Insert a session row (inactive unless told otherwise). */
export async function insertSession(values: {
  modelType: 'column-classifier' | 'boundary-detector'
  modelPath: string
  isActive?: boolean
}) {
  const [row] = await db
    .insert(visionTrainingSessions)
    .values({
      modelType: values.modelType,
      displayName: `test ${values.modelPath}`,
      config: {} as never,
      datasetInfo: {} as never,
      result: {} as never,
      epochHistory: [],
      modelPath: values.modelPath,
      isActive: values.isActive ?? false,
      trainedAt: new Date(),
    })
    .returning()
  return row
}

export async function activeRows() {
  return (await db.select().from(visionTrainingSessions))
    .filter((r) => r.isActive)
    .map((r) => r.modelPath)
    .sort()
}
