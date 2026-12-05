// @vitest-environment node
/**
 * The vision model store: the active.json pointer and which files of a model
 * folder may be served. Runs against a temp folder standing in for
 * data/vision-training/models (process.cwd() is pointed at it).
 */
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'fs'
import { promises as fsPromises } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  activateModel,
  clearActiveModel,
  missingModelFiles,
  ModelFilesMissingError,
  ModelStoreNotWritableError,
  readActiveModel,
  resolveModelFile,
} from '../modelStore'

let root: string
let models: string

const MODEL_JSON = JSON.stringify({
  format: 'graph-model',
  weightsManifest: [{ paths: ['group1-shard1of1.bin'], weights: [] }],
})
const cc = (id: string) => ({ type: 'column-classifier' as const, id })

function makeModel(type: string, id: string, extra: Record<string, string> = {}) {
  const dir = join(models, type, id)
  mkdirSync(join(dir, 'heldout'), { recursive: true })
  writeFileSync(join(dir, 'model.json'), MODEL_JSON)
  writeFileSync(join(dir, 'group1-shard1of1.bin'), Buffer.from([1, 2, 3]))
  writeFileSync(join(dir, 'column-classifier.keras'), 'keras')
  writeFileSync(join(dir, 'column-classifier.h5'), 'h5')
  writeFileSync(join(dir, 'heldout', 'split.json'), '{"test":["p1_s1_x.png"]}')
  for (const [name, body] of Object.entries(extra)) writeFileSync(join(dir, name), body)
  return dir
}

function pointerPath(type = 'column-classifier') {
  return join(models, type, 'active.json')
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'model-store-'))
  models = join(root, 'app', 'data', 'vision-training', 'models')
  mkdirSync(models, { recursive: true })
  vi.spyOn(process, 'cwd').mockReturnValue(join(root, 'app'))
})

afterEach(() => {
  vi.restoreAllMocks()
  rmSync(root, { recursive: true, force: true })
})

describe('active pointer', () => {
  it('activate writes { id, activatedAt } and read returns it', async () => {
    makeModel('column-classifier', 'm1')
    const pointer = await activateModel(cc('m1'))
    expect(pointer.id).toBe('m1')
    expect(Number.isNaN(Date.parse(pointer.activatedAt))).toBe(false)
    expect(JSON.parse(readFileSync(pointerPath(), 'utf8'))).toEqual(pointer)
    expect(await readActiveModel('column-classifier')).toEqual(pointer)
    // other type untouched
    expect(await readActiveModel('boundary-detector')).toBeNull()
  })

  it('leaves no temp file behind and switches to the newer model', async () => {
    makeModel('column-classifier', 'm1')
    makeModel('column-classifier', 'm2')
    await activateModel(cc('m1'))
    await activateModel(cc('m2'))
    expect((await readActiveModel('column-classifier'))?.id).toBe('m2')
    const entries = readdirSync(join(models, 'column-classifier'))
    expect(entries.sort()).toEqual(['active.json', 'm1', 'm2'])
  })

  it('clear removes the pointer (and is fine when there is none)', async () => {
    makeModel('column-classifier', 'm1')
    await activateModel(cc('m1'))
    await clearActiveModel('column-classifier')
    expect(existsSync(pointerPath())).toBe(false)
    expect(await readActiveModel('column-classifier')).toBeNull()
    await clearActiveModel('column-classifier')
  })

  it('reads null with no pointer', async () => {
    expect(await readActiveModel('column-classifier')).toBeNull()
  })

  it.each([
    ['not JSON', '{nope'],
    ['not an object', '"m1"'],
    ['no id', '{"activatedAt":"2026-11-29T00:00:00Z"}'],
    ['traversal id', '{"id":"../m1","activatedAt":"2026-11-29T00:00:00Z"}'],
    ['dot-dot id', '{"id":"..","activatedAt":"2026-11-29T00:00:00Z"}'],
    ['numeric id', '{"id":1,"activatedAt":"2026-11-29T00:00:00Z"}'],
    ['no activatedAt', '{"id":"m1"}'],
  ])('reads null for a malformed pointer (%s)', async (_label, body) => {
    makeModel('column-classifier', 'm1')
    writeFileSync(pointerPath(), body)
    expect(await readActiveModel('column-classifier')).toBeNull()
  })

  it('reads null when the pointer names a folder without model.json', async () => {
    const dir = makeModel('column-classifier', 'm1')
    await activateModel(cc('m1'))
    rmSync(join(dir, 'model.json'))
    expect(await readActiveModel('column-classifier')).toBeNull()
    writeFileSync(pointerPath(), '{"id":"gone","activatedAt":"2026-11-29T00:00:00Z"}')
    expect(await readActiveModel('column-classifier')).toBeNull()
  })

  it('refuses to activate a model without model.json, leaving the pointer as it was', async () => {
    makeModel('column-classifier', 'm1')
    await activateModel(cc('m1'))
    mkdirSync(join(models, 'column-classifier', 'empty'))
    await expect(activateModel(cc('empty'))).rejects.toBeInstanceOf(ModelFilesMissingError)
    await expect(activateModel(cc('missing'))).rejects.toBeInstanceOf(ModelFilesMissingError)
    await expect(activateModel(cc('../m1'))).rejects.toBeInstanceOf(ModelFilesMissingError)
    expect((await readActiveModel('column-classifier'))?.id).toBe('m1')
  })
})

describe('resolveModelFile', () => {
  beforeEach(() => {
    makeModel('column-classifier', 'm1')
  })

  it('serves model.json and weight shards directly in the folder', async () => {
    expect(await resolveModelFile('column-classifier', 'm1', 'model.json')).toMatch(
      /column-classifier\/m1\/model\.json$/
    )
    expect(await resolveModelFile('column-classifier', 'm1', 'group1-shard1of1.bin')).toMatch(
      /group1-shard1of1\.bin$/
    )
  })

  it.each([
    ['unknown type', 'abacus-column-classifier', 'm1', 'model.json'],
    ['type traversal', '..', 'm1', 'model.json'],
    ['id ..', 'column-classifier', '..', 'model.json'],
    ['id .', 'column-classifier', '.', 'model.json'],
    ['id with slash', 'column-classifier', 'm1/heldout', 'split.json'],
    ['id absolute', 'column-classifier', '/etc', 'passwd.json'],
    ['id encoded slash', 'column-classifier', '..%2Fm1', 'model.json'],
    ['id with a dot', 'column-classifier', 'm1.old', 'model.json'],
    ['missing model', 'column-classifier', 'm2', 'model.json'],
    ['heldout via file', 'column-classifier', 'm1', 'heldout/split.json'],
    ['heldout encoded', 'column-classifier', 'm1', 'heldout%2Fsplit.json'],
    ['traversal file', 'column-classifier', 'm1', '../active.json'],
    ['absolute file', 'column-classifier', 'm1', '/etc/hosts.json'],
    ['backslash file', 'column-classifier', 'm1', '..\\active.json'],
    ['hidden file', 'column-classifier', 'm1', '.model.json'],
    ['keras', 'column-classifier', 'm1', 'column-classifier.keras'],
    ['h5', 'column-classifier', 'm1', 'column-classifier.h5'],
    ['subfolder itself', 'column-classifier', 'm1', 'heldout'],
    ['split.json at top level (absent)', 'column-classifier', 'm1', 'split.json'],
    ['non-string', 'column-classifier', 'm1', ['model.json']],
  ])('rejects %s', async (_label, type, id, file) => {
    expect(await resolveModelFile(type, id, file)).toBeNull()
  })

  it('rejects a directory named like a servable file', async () => {
    mkdirSync(join(models, 'column-classifier', 'm1', 'dir.json'))
    expect(await resolveModelFile('column-classifier', 'm1', 'dir.json')).toBeNull()
  })

  it('rejects a symlinked file that leaves the folder', async () => {
    const outside = join(root, 'secret.json')
    writeFileSync(outside, '{"secret":true}')
    symlinkSync(outside, join(models, 'column-classifier', 'm1', 'leak.json'))
    symlinkSync(
      join(models, 'column-classifier', 'm1', 'heldout', 'split.json'),
      join(models, 'column-classifier', 'm1', 'split.json')
    )
    expect(await resolveModelFile('column-classifier', 'm1', 'leak.json')).toBeNull()
    expect(await resolveModelFile('column-classifier', 'm1', 'split.json')).toBeNull()
  })

  it('rejects a model folder that is a symlink to elsewhere', async () => {
    const elsewhere = join(root, 'elsewhere')
    mkdirSync(elsewhere)
    writeFileSync(join(elsewhere, 'model.json'), '{}')
    symlinkSync(elsewhere, join(models, 'column-classifier', 'linked'))
    expect(await resolveModelFile('column-classifier', 'linked', 'model.json')).toBeNull()
    await expect(activateModel(cc('linked'))).rejects.toBeInstanceOf(ModelFilesMissingError)
  })
})

describe('missingModelFiles', () => {
  it('is empty for a complete model', async () => {
    makeModel('column-classifier', 'm1')
    expect(await missingModelFiles(cc('m1'))).toEqual([])
  })

  it('names a weight file model.json lists but the folder lacks, and activation refuses it', async () => {
    makeModel('column-classifier', 'm1')
    makeModel('column-classifier', 'm2')
    await activateModel(cc('m1'))
    rmSync(join(models, 'column-classifier', 'm2', 'group1-shard1of1.bin'))
    expect(await missingModelFiles(cc('m2'))).toEqual(['group1-shard1of1.bin'])
    await expect(activateModel(cc('m2'))).rejects.toMatchObject({
      code: 'MODEL_FILES_MISSING',
      missing: ['group1-shard1of1.bin'],
    })
    expect((await readActiveModel('column-classifier'))?.id).toBe('m1')
  })

  it('refuses weights named outside the folder', async () => {
    makeModel('column-classifier', 'm1', {
      'model.json': JSON.stringify({ weightsManifest: [{ paths: ['heldout/split.json'] }] }),
    })
    expect(await missingModelFiles(cc('m1'))).toEqual(['heldout/split.json'])
  })

  it('names model.json when it is missing or not a model', async () => {
    makeModel('column-classifier', 'm1', { 'model.json': '{nope' })
    expect(await missingModelFiles(cc('m1'))).toEqual(['model.json (not JSON)'])
    expect(await missingModelFiles(cc('absent'))).toEqual(['model.json'])
  })
})

describe('reading the pointer on NFS', () => {
  it.each(['ESTALE', 'ENOENT'])('tries again once after %s mid-rename', async (code) => {
    makeModel('column-classifier', 'm1')
    await activateModel(cc('m1'))
    const real = fsPromises.readFile
    const spy = vi.spyOn(fsPromises, 'readFile').mockImplementationOnce(async () => {
      throw Object.assign(new Error(code), { code })
    })
    expect((await readActiveModel('column-classifier'))?.id).toBe('m1')
    expect(spy).toHaveBeenCalledTimes(2)
    spy.mockImplementation(real)
  })

  it('answers none when the pointer is still not there the second time', async () => {
    makeModel('column-classifier', 'm1')
    await activateModel(cc('m1'))
    vi.spyOn(fsPromises, 'readFile').mockImplementation(async () => {
      throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' })
    })
    expect(await readActiveModel('column-classifier')).toBeNull()
  })

  it('throws (not "none") when ESTALE persists', async () => {
    makeModel('column-classifier', 'm1')
    await activateModel(cc('m1'))
    vi.spyOn(fsPromises, 'readFile').mockImplementation(async () => {
      throw Object.assign(new Error('ESTALE'), { code: 'ESTALE' })
    })
    await expect(readActiveModel('column-classifier')).rejects.toMatchObject({ code: 'ESTALE' })
  })

  it.each(['EIO', 'EACCES', 'EMFILE'])(
    'throws (not "none") when reading the pointer fails with %s',
    async (code) => {
      makeModel('column-classifier', 'm1')
      await activateModel(cc('m1'))
      const spy = vi.spyOn(fsPromises, 'readFile').mockImplementationOnce(async () => {
        throw Object.assign(new Error(code), { code })
      })
      await expect(readActiveModel('column-classifier')).rejects.toMatchObject({ code })
      expect(spy).toHaveBeenCalledTimes(1)
    }
  )

  it('throws (not "none") when checking the model folder fails transiently', async () => {
    makeModel('column-classifier', 'm1')
    await activateModel(cc('m1'))
    vi.spyOn(fsPromises, 'stat').mockImplementationOnce(async () => {
      throw Object.assign(new Error('EIO'), { code: 'EIO' })
    })
    await expect(readActiveModel('column-classifier')).rejects.toMatchObject({ code: 'EIO' })
    // and a pointer naming a folder that is really gone is still "none"
    writeFileSync(pointerPath(), '{"id":"gone","activatedAt":"2026-11-29T00:00:00Z"}')
    expect(await readActiveModel('column-classifier')).toBeNull()
  })
})

describe('a models folder this server may not write', () => {
  it('refuses with ModelStoreNotWritableError and leaves no temp file', async () => {
    makeModel('column-classifier', 'm1')
    const dir = join(models, 'column-classifier')
    chmodSync(dir, 0o555)
    try {
      await expect(activateModel(cc('m1'))).rejects.toBeInstanceOf(ModelStoreNotWritableError)
    } finally {
      chmodSync(dir, 0o755)
    }
    expect(readdirSync(dir).sort()).toEqual(['m1'])
  })
})

describe('a frame finder (finder.json naming two networks)', () => {
  const ff = (id: string) => ({ type: 'frame-finder' as const, id })
  const FINDER_JSON = JSON.stringify({
    version: 1,
    threshold: 0.57,
    find: { model: 'find-model.json', input: [320, 192, 3] },
    refine: { model: 'refine-model.json', input: [64, 64, 3] },
  })
  const graph = (bin: string) =>
    JSON.stringify({ format: 'graph-model', weightsManifest: [{ paths: [bin], weights: [] }] })

  function makeFinder(id: string, skip: string[] = []) {
    const dir = join(models, 'frame-finder', id)
    mkdirSync(dir, { recursive: true })
    const files: Record<string, string> = {
      'finder.json': FINDER_JSON,
      'find-model.json': graph('find.bin'),
      'find.bin': 'f',
      'refine-model.json': graph('refine.bin'),
      'refine.bin': 'r',
    }
    for (const [name, body] of Object.entries(files)) {
      if (!skip.includes(name)) writeFileSync(join(dir, name), body)
    }
    return dir
  }

  it('is served once complete, and its files resolve', async () => {
    makeFinder('f1')
    expect(await missingModelFiles(ff('f1'))).toEqual([])
    await activateModel(ff('f1'))
    expect((await readActiveModel('frame-finder'))?.id).toBe('f1')
    for (const file of ['finder.json', 'find-model.json', 'refine.bin']) {
      expect(await resolveModelFile('frame-finder', 'f1', file)).not.toBeNull()
    }
  })

  it('names what is missing: the manifest, a network, a weight file', async () => {
    makeFinder('a', ['finder.json'])
    makeFinder('b', ['refine-model.json'])
    makeFinder('c', ['find.bin'])
    expect(await missingModelFiles(ff('a'))).toEqual(['finder.json'])
    expect(await missingModelFiles(ff('b'))).toEqual(['refine-model.json'])
    expect(await missingModelFiles(ff('c'))).toEqual(['find.bin'])
    await expect(activateModel(ff('c'))).rejects.toBeInstanceOf(ModelFilesMissingError)
  })

  it('refuses a finder.json it cannot run', async () => {
    const dir = makeFinder('d')
    writeFileSync(join(dir, 'finder.json'), JSON.stringify({ version: 2, threshold: 0.5 }))
    expect(await missingModelFiles(ff('d'))).toEqual(['finder.json (not a finder manifest)'])
  })

  it('is not served without finder.json', async () => {
    const dir = makeFinder('e')
    await activateModel(ff('e'))
    rmSync(join(dir, 'finder.json'))
    expect(await readActiveModel('frame-finder')).toBeNull()
  })
})
