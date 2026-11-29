// @vitest-environment node
/**
 * activateSession against a real (isolated) database and a temp models
 * folder: the pointer is written first, a failed database step is repaired by
 * running it again, activations in a row leave one active row, and an
 * incomplete model is refused with nothing changed.
 */
import { rmSync } from 'fs'
import { join } from 'path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.hoisted(() => {
  process.env.DATABASE_URL = `file:${process.env.TMPDIR ?? '/tmp'}/vision-activate-${process.pid}.db`
})
vi.unmock('@/db')

import { LibSQLDatabase } from 'drizzle-orm/libsql'
import { activateSession, isSessionActive, isSessionServed } from '../activateSession'
import { ModelFilesMissingError, readActiveModel } from '../modelStore'
import { activeRows, insertSession, type StoreFixture, setUpStore } from './visionStoreFixture'

let store: StoreFixture

beforeEach(async () => {
  store = await setUpStore()
})

afterEach(() => {
  store.cleanup()
})

describe('activateSession', () => {
  it('writes the pointer, then flags this row the one active row of its type', async () => {
    store.makeModel('column-classifier', 'old')
    store.makeModel('column-classifier', 'new')
    store.makeModel('boundary-detector', 'bd')
    await insertSession({
      modelType: 'column-classifier',
      modelPath: 'column-classifier/old',
      isActive: true,
    })
    await insertSession({
      modelType: 'boundary-detector',
      modelPath: 'boundary-detector/bd',
      isActive: true,
    })
    const row = await insertSession({
      modelType: 'column-classifier',
      modelPath: 'column-classifier/new',
    })

    const updated = await activateSession(row)

    expect(updated.isActive).toBe(true)
    expect((await readActiveModel('column-classifier'))?.id).toBe('new')
    expect(await activeRows()).toEqual(['boundary-detector/bd', 'column-classifier/new'])
    expect(await isSessionActive(updated)).toBe(true)
  })

  it('a failed database step leaves the pointer written; running it again fixes the flags', async () => {
    store.makeModel('column-classifier', 'old')
    store.makeModel('column-classifier', 'new')
    await insertSession({
      modelType: 'column-classifier',
      modelPath: 'column-classifier/old',
      isActive: true,
    })
    const row = await insertSession({
      modelType: 'column-classifier',
      modelPath: 'column-classifier/new',
    })

    // '@/db' is a lazy proxy; fail the batch on the drizzle class it wraps
    const batch = vi
      .spyOn(LibSQLDatabase.prototype, 'batch')
      .mockRejectedValueOnce(new Error('database went away'))
    await expect(activateSession(row)).rejects.toThrow('database went away')
    expect((await readActiveModel('column-classifier'))?.id).toBe('new')
    expect(await activeRows()).toEqual(['column-classifier/old'])
    // Half-done: served but not flagged, so not "already active"
    expect(await isSessionServed(row)).toBe(true)
    expect(await isSessionActive(row)).toBe(false)

    batch.mockRestore()
    await activateSession(row)
    expect(await activeRows()).toEqual(['column-classifier/new'])
  })

  it('two activations one after the other end with one active row', async () => {
    store.makeModel('column-classifier', 'a')
    store.makeModel('column-classifier', 'b')
    const a = await insertSession({
      modelType: 'column-classifier',
      modelPath: 'column-classifier/a',
    })
    const b = await insertSession({
      modelType: 'column-classifier',
      modelPath: 'column-classifier/b',
    })

    await activateSession(a)
    await activateSession(b)

    expect(await activeRows()).toEqual(['column-classifier/b'])
    expect((await readActiveModel('column-classifier'))?.id).toBe('b')
    expect(await isSessionActive({ ...a, isActive: false })).toBe(false)
  })

  it('refuses a folder missing a weight file, changing nothing', async () => {
    store.makeModel('column-classifier', 'old')
    const dir = store.makeModel('column-classifier', 'partial')
    rmSync(join(dir, 'group1-shard1of1.bin'))
    const old = await insertSession({
      modelType: 'column-classifier',
      modelPath: 'column-classifier/old',
    })
    await activateSession(old)
    const partial = await insertSession({
      modelType: 'column-classifier',
      modelPath: 'column-classifier/partial',
    })

    await expect(activateSession(partial)).rejects.toBeInstanceOf(ModelFilesMissingError)

    expect((await readActiveModel('column-classifier'))?.id).toBe('old')
    expect(await activeRows()).toEqual(['column-classifier/old'])
  })

  it('refuses a modelPath that is not <its type>/<id>', async () => {
    store.makeModel('column-classifier', 'm1')
    for (const modelPath of [
      'column-classifier/m1/',
      '../column-classifier/m1',
      'boundary-detector/m1',
    ]) {
      const row = await insertSession({ modelType: 'column-classifier', modelPath })
      await expect(activateSession(row)).rejects.toBeInstanceOf(ModelFilesMissingError)
    }
    expect(await readActiveModel('column-classifier')).toBeNull()
    expect(await activeRows()).toEqual([])
  })
})
