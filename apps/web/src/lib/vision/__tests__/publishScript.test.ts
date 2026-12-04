// @vitest-environment node
/**
 * scripts/publish-vision-model.sh, run for real against two temp folders
 * (VISION_MODEL_SRC = the laptop's models, VISION_MODEL_DEST = the far side).
 * Nothing here reaches a network.
 */
import { spawnSync } from 'child_process'
import { promises as fs } from 'fs'
import os from 'os'
import path from 'path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

const SCRIPT = path.resolve(__dirname, '../../../../scripts/publish-vision-model.sh')
const TYPE = 'column-classifier'

const hasTools = ['bash', 'rsync', 'node'].every(
  (tool) => spawnSync('which', [tool], { encoding: 'utf8' }).status === 0
)

describe.skipIf(!hasTools)('publish-vision-model.sh', () => {
  let root: string
  let src: string
  let dest: string

  async function makeModel(id: string, options: { withWeights?: boolean } = {}) {
    const dir = path.join(src, TYPE, id)
    await fs.mkdir(path.join(dir, 'heldout'), { recursive: true })
    await fs.writeFile(
      path.join(dir, 'model.json'),
      JSON.stringify({ weightsManifest: [{ paths: ['group1-shard1of1.bin'] }] })
    )
    if (options.withWeights !== false) {
      await fs.writeFile(path.join(dir, 'group1-shard1of1.bin'), `weights of ${id}`)
    }
    // Things that must never be sent
    await fs.writeFile(path.join(dir, 'heldout', 'split.json'), '{"files":["player-1.png"]}')
    await fs.writeFile(path.join(dir, 'model.keras'), 'keras')
  }

  function publish(args: string[], env: Record<string, string> = {}) {
    return spawnSync('bash', [SCRIPT, ...args], {
      encoding: 'utf8',
      env: { ...process.env, VISION_MODEL_SRC: src, VISION_MODEL_DEST: dest, ...env },
    })
  }

  async function exists(...parts: string[]) {
    return fs.access(path.join(dest, ...parts)).then(
      () => true,
      () => false
    )
  }

  async function served(): Promise<string | null> {
    try {
      return JSON.parse(await fs.readFile(path.join(dest, TYPE, 'active.json'), 'utf8')).id
    } catch {
      return null
    }
  }

  async function destEntries(): Promise<string[]> {
    try {
      return (await fs.readdir(path.join(dest, TYPE))).sort()
    } catch {
      return []
    }
  }

  beforeEach(async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), 'publish-model-'))
    src = path.join(root, 'laptop')
    dest = path.join(root, 'far-side')
    await fs.mkdir(src, { recursive: true })
    await fs.mkdir(dest, { recursive: true })
  })

  afterEach(async () => {
    await fs.rm(root, { recursive: true, force: true })
  })

  it('sends the model files, then serves the id', async () => {
    await makeModel('model-a')
    const run = publish([TYPE, 'model-a'])
    expect(run.status, run.stderr).toBe(0)

    expect(await fs.readdir(path.join(dest, TYPE, 'model-a'))).toEqual([
      'group1-shard1of1.bin',
      'model.json',
    ])
    expect(await served()).toBe('model-a')
    // No temporary names left beside it
    expect(await destEntries()).toEqual(['active.json', 'model-a'])
  })

  it('refuses an id that is already published, and changes nothing', async () => {
    await makeModel('model-a')
    expect(publish([TYPE, 'model-a']).status).toBe(0)
    await fs.writeFile(path.join(src, TYPE, 'model-a', 'group1-shard1of1.bin'), 'retrained')

    const again = publish([TYPE, 'model-a'])
    expect(again.status).toBe(1)
    expect(again.stderr).toContain('already exists')
    expect(
      await fs.readFile(path.join(dest, TYPE, 'model-a', 'group1-shard1of1.bin'), 'utf8')
    ).toBe('weights of model-a')
    expect(await served()).toBe('model-a')
  })

  it('--no-activate uploads without serving; --activate-only serves it later', async () => {
    await makeModel('model-a')
    expect(publish(['--no-activate', TYPE, 'model-a']).status).toBe(0)
    expect(await exists(TYPE, 'model-a', 'model.json')).toBe(true)
    expect(await served()).toBeNull()

    const serve = publish(['--activate-only', TYPE, 'model-a'])
    expect(serve.status, serve.stderr).toBe(0)
    expect(await served()).toBe('model-a')
  })

  it('--activate-only goes back to an earlier model without its local copy', async () => {
    await makeModel('model-a')
    await makeModel('model-b')
    expect(publish([TYPE, 'model-a']).status).toBe(0)
    expect(publish([TYPE, 'model-b']).status).toBe(0)
    expect(await served()).toBe('model-b')

    await fs.rm(path.join(src, TYPE, 'model-a'), { recursive: true })
    const back = publish(['--activate-only', TYPE, 'model-a'])
    expect(back.status, back.stderr).toBe(0)
    expect(await served()).toBe('model-a')
  })

  it('--activate-only refuses an id that was never published', async () => {
    await makeModel('model-a')
    expect(publish([TYPE, 'model-a']).status).toBe(0)

    const run = publish(['--activate-only', TYPE, 'model-z'])
    expect(run.status).toBe(1)
    expect(run.stderr).toContain('not published')
    expect(await served()).toBe('model-a')
  })

  it('--dry-run changes nothing', async () => {
    await makeModel('model-a')
    const run = publish(['--dry-run', TYPE, 'model-a'])
    expect(run.status, run.stderr).toBe(0)
    expect(await destEntries()).toEqual([])
  })

  it('sends nothing when a weight file the model names is missing', async () => {
    await makeModel('model-a', { withWeights: false })
    const run = publish([TYPE, 'model-a'])
    expect(run.status).toBe(1)
    expect(run.stderr).toContain('group1-shard1of1.bin')
    expect(await destEntries()).toEqual([])
  })

  it('an upload that stops halfway leaves no id behind and keeps the served model', async () => {
    await makeModel('model-a')
    await makeModel('model-b')
    expect(publish([TYPE, 'model-a']).status).toBe(0)

    // An rsync that fails, ahead of the real one on PATH
    const fakeBin = path.join(root, 'bin')
    await fs.mkdir(fakeBin)
    await fs.writeFile(path.join(fakeBin, 'rsync'), '#!/bin/bash\nexit 23\n', { mode: 0o755 })

    const run = publish([TYPE, 'model-b'], { PATH: `${fakeBin}:${process.env.PATH}` })
    expect(run.status).not.toBe(0)
    expect(await destEntries()).toEqual(['active.json', 'model-a'])
    expect(await served()).toBe('model-a')

    // The id is still free: the same publish works once the upload does
    expect(publish([TYPE, 'model-b']).status).toBe(0)
    expect(await served()).toBe('model-b')
  })

  it('a frame finder: sends finder.json and both networks, refuses one without its weights', async () => {
    const dir = path.join(src, 'frame-finder', 'finder-a')
    await fs.mkdir(dir, { recursive: true })
    const finder = {
      version: 1,
      threshold: 0.57,
      find: { model: 'find-model.json', input: [320, 192, 3] },
      refine: { model: 'refine-model.json', input: [64, 64, 3] },
    }
    await fs.writeFile(path.join(dir, 'finder.json'), JSON.stringify(finder))
    for (const net of ['find', 'refine']) {
      await fs.writeFile(
        path.join(dir, `${net}-model.json`),
        JSON.stringify({ weightsManifest: [{ paths: [`${net}.bin`] }] })
      )
    }
    await fs.writeFile(path.join(dir, 'find.bin'), 'find weights')

    const refused = publish(['frame-finder', 'finder-a'])
    expect(refused.status).toBe(1)
    expect(refused.stderr).toContain('refine.bin')

    await fs.writeFile(path.join(dir, 'refine.bin'), 'refine weights')
    const run = publish(['frame-finder', 'finder-a'])
    expect(run.status, run.stderr).toBe(0)
    expect((await fs.readdir(path.join(dest, 'frame-finder', 'finder-a'))).sort()).toEqual([
      'find-model.json',
      'find.bin',
      'finder.json',
      'refine-model.json',
      'refine.bin',
    ])
    const pointer = JSON.parse(
      await fs.readFile(path.join(dest, 'frame-finder', 'active.json'), 'utf8')
    )
    expect(pointer.id).toBe('finder-a')
    expect(publish(['--activate-only', 'frame-finder', 'finder-a']).status).toBe(0)
  })

  it('a column counter: sends model.json, its weights and counter.json, as a column classifier does', async () => {
    const dir = path.join(src, 'column-counter', 'counter-a')
    await fs.mkdir(path.join(dir, 'heldout'), { recursive: true })
    await fs.writeFile(
      path.join(dir, 'model.json'),
      JSON.stringify({ weightsManifest: [{ paths: ['group1-shard1of1.bin'] }] })
    )
    await fs.writeFile(path.join(dir, 'counter.json'), '{"version":1}')
    await fs.writeFile(path.join(dir, 'heldout', 'compare.json'), '{}')
    await fs.writeFile(path.join(dir, 'column-counter.keras'), 'keras')
    expect(publish(['column-counter', 'counter-a']).status).toBe(1)

    await fs.writeFile(path.join(dir, 'group1-shard1of1.bin'), 'counter weights')
    const run = publish(['column-counter', 'counter-a'])
    expect(run.status, run.stderr).toBe(0)
    expect((await fs.readdir(path.join(dest, 'column-counter', 'counter-a'))).sort()).toEqual([
      'counter.json',
      'group1-shard1of1.bin',
      'model.json',
    ])
    const pointer = JSON.parse(
      await fs.readFile(path.join(dest, 'column-counter', 'active.json'), 'utf8')
    )
    expect(pointer.id).toBe('counter-a')
  })

  it('rejects ids and types that are not plain names', async () => {
    expect(publish([TYPE, '../escape']).status).toBe(2)
    expect(publish(['other-type', 'model-a']).status).toBe(2)
    expect(publish(['--no-activate', '--activate-only', TYPE, 'model-a']).status).toBe(2)
    expect(await destEntries()).toEqual([])
  })
})
