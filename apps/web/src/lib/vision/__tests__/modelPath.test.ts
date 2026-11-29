// @vitest-environment node
import { promises as fs } from 'fs'
import os from 'os'
import path from 'path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { modelDirOf, parseModelPath, removeModelDir } from '../modelPath'

describe('parseModelPath', () => {
  it('accepts <type>/<id> for both model types', () => {
    expect(parseModelPath('column-classifier/be21nsxiaret2yq2708qhsaa')).toEqual({
      type: 'column-classifier',
      id: 'be21nsxiaret2yq2708qhsaa',
    })
    expect(parseModelPath('boundary-detector/sitting_split-2026')).toEqual({
      type: 'boundary-detector',
      id: 'sitting_split-2026',
    })
  })

  it.each([
    ['..'],
    ['../..'],
    ['../../..'],
    ['column-classifier'],
    ['column-classifier/'],
    ['column-classifier/abc/'],
    ['column-classifier/abc/def'],
    ['column-classifier/..'],
    ['column-classifier/.'],
    ['column-classifier/.hidden'],
    ['column-classifier/-rf'],
    ['column-classifier/a b'],
    ['column-classifier/a\\b'],
    ['column-classifier/a%2Fb'],
    ['column-classifier/abc\n'],
    ['column-classifier/abc\0'],
    ['/column-classifier/abc'],
    ['/etc/passwd'],
    ['other-type/abc'],
    ['Column-Classifier/abc'],
    [''],
    [`column-classifier/${'a'.repeat(129)}`],
  ])('refuses %j', (value) => {
    expect(parseModelPath(value)).toBeNull()
  })

  it.each([[undefined], [null], [42], [{}], [['column-classifier', 'abc']]])(
    'refuses a non-string %j',
    (value) => {
      expect(parseModelPath(value)).toBeNull()
    }
  )
})

describe('removeModelDir', () => {
  let root: string
  let base: string

  beforeEach(async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), 'model-path-'))
    base = path.join(root, 'data', 'vision-training', 'models')
    await fs.mkdir(path.join(base, 'column-classifier', 'keep'), { recursive: true })
    await fs.mkdir(path.join(base, 'column-classifier', 'gone'), { recursive: true })
    await fs.writeFile(path.join(base, 'column-classifier', 'keep', 'model.json'), '{}')
    await fs.writeFile(path.join(base, 'column-classifier', 'gone', 'model.json'), '{}')
    await fs.writeFile(path.join(root, 'data', 'precious.txt'), 'pictures')
  })

  afterEach(async () => {
    await fs.rm(root, { recursive: true, force: true })
  })

  it('removes exactly the named model folder', async () => {
    expect(await removeModelDir('column-classifier/gone', base)).toBe('removed')
    await expect(fs.access(path.join(base, 'column-classifier', 'gone'))).rejects.toThrow()
    await fs.access(path.join(base, 'column-classifier', 'keep', 'model.json'))
    await fs.access(path.join(root, 'data', 'precious.txt'))
  })

  it.each([
    ['../..'],
    ['..'],
    ['column-classifier'],
    ['column-classifier/keep/'],
    ['column-classifier/keep/..'],
    ['column-classifier/..'],
  ])('removes nothing for %j', async (value) => {
    expect(await removeModelDir(value, base)).toBe('refused')
    await fs.access(path.join(base, 'column-classifier', 'keep', 'model.json'))
    await fs.access(path.join(base, 'column-classifier', 'gone', 'model.json'))
    await fs.access(path.join(root, 'data', 'precious.txt'))
  })

  it('is not an error when the folder is already gone', async () => {
    expect(await removeModelDir('column-classifier/never-was', base)).toBe('removed')
  })

  it('builds a folder inside the base only', () => {
    const dir = modelDirOf({ type: 'boundary-detector', id: 'abc' }, base)
    expect(dir).toBe(path.join(base, 'boundary-detector', 'abc'))
  })
})
