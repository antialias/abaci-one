// @vitest-environment node
/**
 * The vision model store: the active.json pointer and which files of a model
 * folder may be served. Runs against a temp folder standing in for
 * data/vision-training/models (process.cwd() is pointed at it).
 */
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  activateModel,
  clearActiveModel,
  ModelFilesMissingError,
  parseModelPath,
  readActiveModel,
  resolveModelFile,
} from '../modelStore'

let root: string
let models: string

function makeModel(type: string, id: string, extra: Record<string, string> = {}) {
  const dir = join(models, type, id)
  mkdirSync(join(dir, 'heldout'), { recursive: true })
  writeFileSync(join(dir, 'model.json'), '{"format":"graph-model"}')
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
    const pointer = await activateModel('column-classifier', 'm1')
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
    await activateModel('column-classifier', 'm1')
    await activateModel('column-classifier', 'm2')
    expect((await readActiveModel('column-classifier'))?.id).toBe('m2')
    const entries = readdirSync(join(models, 'column-classifier'))
    expect(entries.sort()).toEqual(['active.json', 'm1', 'm2'])
  })

  it('clear removes the pointer (and is fine when there is none)', async () => {
    makeModel('column-classifier', 'm1')
    await activateModel('column-classifier', 'm1')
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
    await activateModel('column-classifier', 'm1')
    rmSync(join(dir, 'model.json'))
    expect(await readActiveModel('column-classifier')).toBeNull()
    writeFileSync(pointerPath(), '{"id":"gone","activatedAt":"2026-11-29T00:00:00Z"}')
    expect(await readActiveModel('column-classifier')).toBeNull()
  })

  it('refuses to activate a model without model.json, leaving the pointer as it was', async () => {
    makeModel('column-classifier', 'm1')
    await activateModel('column-classifier', 'm1')
    mkdirSync(join(models, 'column-classifier', 'empty'))
    await expect(activateModel('column-classifier', 'empty')).rejects.toBeInstanceOf(
      ModelFilesMissingError
    )
    await expect(activateModel('column-classifier', 'missing')).rejects.toBeInstanceOf(
      ModelFilesMissingError
    )
    await expect(activateModel('column-classifier', '../m1')).rejects.toBeInstanceOf(
      ModelFilesMissingError
    )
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
    await expect(activateModel('column-classifier', 'linked')).rejects.toBeInstanceOf(
      ModelFilesMissingError
    )
  })
})

describe('parseModelPath', () => {
  it('maps a session modelPath "<type>/<id>"', () => {
    expect(parseModelPath('column-classifier/abc123')).toEqual({
      type: 'column-classifier',
      id: 'abc123',
    })
    expect(parseModelPath('boundary-detector/x')).toEqual({ type: 'boundary-detector', id: 'x' })
  })

  it.each([
    'column-classifier',
    'nope/abc',
    'column-classifier/../x',
    'column-classifier/a/b',
    '',
  ])('rejects %j', (modelPath) => {
    expect(parseModelPath(modelPath)).toBeNull()
  })
})
