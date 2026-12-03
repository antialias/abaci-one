/**
 * VideoEncoder with the real ffmpeg: the phone's frames cut on the slots (Gitea #68) are odd-wide
 * at some column counts, and their size changes when the count does. Both must still make a video.
 *
 * Skipped when ffmpeg/ffprobe aren't on PATH, as buildPreviewVideo's test is.
 */
// @vitest-environment node
import { execFile } from 'child_process'
import { mkdir, mkdtemp, rm } from 'fs/promises'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { VideoEncoder } from '../VideoEncoder'

function exec(cmd: string, args: string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, (err, stdout) => (err ? reject(err) : resolve(stdout.toString())))
  })
}
const has = (name: string) =>
  exec('which', [name]).then(
    () => true,
    () => false
  )

/** Frames named as the recorder names them, each a test picture of the given size */
async function frames(dir: string, sizes: string[]) {
  await mkdir(dir, { recursive: true })
  for (const [i, size] of sizes.entries()) {
    await exec('ffmpeg', [
      '-loglevel',
      'error',
      '-y',
      '-f',
      'lavfi',
      '-i',
      `testsrc=size=${size}`,
      '-frames:v',
      '1',
      join(dir, `frame_${String(i).padStart(6, '0')}.jpg`),
    ])
  }
}

async function probe(file: string) {
  const out = await exec('ffprobe', [
    '-v',
    'error',
    '-select_streams',
    'v:0',
    '-count_frames',
    '-show_entries',
    'stream=width,height,nb_read_frames',
    '-of',
    'json',
    file,
  ])
  return JSON.parse(out).streams[0]
}

const ready = (await has('ffmpeg')) && (await has('ffprobe'))

describe.skipIf(!ready)('VideoEncoder with ffmpeg', () => {
  let root: string
  beforeAll(async () => {
    root = await mkdtemp(join(tmpdir(), 'video-encoder-'))
  })
  afterAll(async () => {
    await rm(root, { recursive: true, force: true })
  })

  it('encodes odd-wide frames (the 3-column slot canvas, 247 × 410), padded to even', async () => {
    const dir = join(root, 'odd')
    await frames(dir, Array(5).fill('247x410'))
    const out = join(root, 'odd.mp4')
    const result = await VideoEncoder.encode({
      framesDir: dir,
      outputPath: out,
      preset: 'ultrafast',
    })
    expect(result).toMatchObject({ success: true })
    expect(await probe(out)).toMatchObject({
      width: 248,
      height: 410,
      nb_read_frames: '5',
    })
  }, 60_000)

  it('encodes frames whose size changes part way (the count changed)', async () => {
    const dir = join(root, 'change')
    await frames(dir, [...Array(4).fill('310x410'), ...Array(4).fill('1065x410')])
    const out = join(root, 'change.mp4')
    const result = await VideoEncoder.encode({
      framesDir: dir,
      outputPath: out,
      preset: 'ultrafast',
    })
    expect(result).toMatchObject({ success: true })
    expect(await probe(out)).toMatchObject({ width: 310, height: 410, nb_read_frames: '8' })
  }, 60_000)
})
