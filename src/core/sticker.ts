/**
 * Utilitas stiker WebP 512×512
 *
 * - Center-crop 1:1 ke 512×512.
 * - Sudut sedikit membulat (radius 24).
 * - EXIF pack (nama pack & author) via node-webpmux atau fallback chunk RIFF.
 * - Konversi gambar/video lewat ffmpeg; sharp opsional untuk gambar.
 *
 * Dipakai bersama oleh plugin audiosticker dan brat.
 */

import { execFile } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import fs from 'node:fs/promises'
import { createRequire } from 'node:module'
import os from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'

const execFileAsync = promisify(execFile)
const optionalRequire = createRequire(import.meta.url)

/** Binary ffmpeg (bisa dioverride lewat environment FFMPEG_PATH). */
export const FFMPEG = process.env.FFMPEG_PATH || 'ffmpeg'

/** Batas durasi stiker animasi (detik). */
export const MAX_STICKER_SECONDS = 25

/** Radius sudut stiker (px pada kanvas 512×512). */
export const CORNER_RADIUS = 24

/** Jalankan ffmpeg dengan pesan jelas kalau binary-nya tidak ada. */
export async function execFfmpeg(args: string[]): Promise<{ stdout: string; stderr: string }> {
  try {
    return await execFileAsync(FFMPEG, args)
  } catch (err) {
    if ((err as NodeJS.ErrnoException)?.code === 'ENOENT') {
      throw new Error(
        'ffmpeg tidak ditemukan di server. Pasang ffmpeg atau set environment FFMPEG_PATH ke lokasi binary ffmpeg.'
      )
    }
    throw err
  }
}

/** Durasi media (detik) dari stderr `ffmpeg -i`; 0 kalau tidak terbaca. */
async function probeSeconds(filePath: string): Promise<number> {
  try {
    await execFfmpeg(['-i', filePath])
  } catch (err) {
    const stderr = String((err as { stderr?: string }).stderr ?? '')
    const match = /Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(stderr)
    if (match) return Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3])
  }
  return 0
}

/** Ekspresi alpha geq: alpha asli dipertahankan, sudut dibuat membulat. */
export function roundedAlphaExpr(radius = CORNER_RADIUS): string {
  const ex = 'min(X,W-1-X)'
  const ey = 'min(Y,H-1-Y)'
  const corner = `lt(${ex},${radius})*lt(${ey},${radius})`
  const coverage = `clip(${radius}+0.5-hypot(${radius}-${ex},${radius}-${ey}),0,1)`
  return `if(${corner},alpha(X,Y)*${coverage},alpha(X,Y))`
}

/** Ekspresi luma geq untuk mask abu-abu rounded-rect (dipakai jalur video). */
export function roundedMaskLumExpr(radius = CORNER_RADIUS): string {
  const ex = 'min(X,W-1-X)'
  const ey = 'min(Y,H-1-Y)'
  const corner = `lt(${ex},${radius})*lt(${ey},${radius})`
  const coverage = `clip(${radius}+0.5-hypot(${radius}-${ex},${radius}-${ey}),0,1)`
  return `if(${corner},255*${coverage},255)`
}

export function isWebpAnimated(buf: Buffer): boolean {
  if (!Buffer.isBuffer(buf) || buf.length < 22) return false
  if (buf.toString('ascii', 12, 16) === 'VP8X' && (buf[20]! & 0x02) !== 0) return true
  return buf.includes(Buffer.from('ANIM'))
}

/**
 * Video apa pun → WebP animasi 512×512 (center-crop, sudut membulat).
 * `seconds` adalah durasi sumber; kalau 0, durasi dibaca dari file.
 */
export async function videoBufferToAnimatedWebp(buffer: Buffer, seconds = 0): Promise<Buffer> {
  const tmpId = randomBytes(6).toString('hex')
  const inPath = path.join(os.tmpdir(), `stk_vid_${tmpId}.mp4`)
  const outPath = path.join(os.tmpdir(), `stk_out_${tmpId}.webp`)
  const maskPath = path.join(os.tmpdir(), `stk_mask_${tmpId}.png`)

  const encodeAttempt = async (fps: number, qv: number, outputSeconds: number, maskSeconds: number): Promise<Buffer> => {
    await execFfmpeg([
      '-y',
      '-i', inPath,
      '-loop', '1',
      '-t', String(maskSeconds),
      '-i', maskPath,
      '-filter_complex',
      `[0:v]fps=${fps},scale=512:512:force_original_aspect_ratio=increase,crop=512:512,format=rgba[base];` +
        `[1:v]fps=${fps},format=gray[mask];` +
        `[base][mask]alphamerge[out]`,
      '-map', '[out]',
      '-t', String(outputSeconds),
      '-c:v', 'libwebp',
      '-lossless', '0',
      '-compression_level', '6',
      '-q:v', String(qv),
      '-loop', '0',
      '-preset', 'picture',
      '-an',
      outPath
    ])
    return await fs.readFile(outPath)
  }

  try {
    await fs.writeFile(inPath, buffer)
    const inputSeconds = seconds > 0 ? seconds : await probeSeconds(inPath)
    const outputSeconds = inputSeconds > 0 ? Math.min(MAX_STICKER_SECONDS, inputSeconds) : MAX_STICKER_SECONDS
    const maskSeconds = outputSeconds + 1

    await execFfmpeg([
      '-y',
      '-f', 'lavfi',
      '-i', 'color=c=white:s=512x512:d=1',
      '-vf', `format=gray,geq=lum='${roundedMaskLumExpr()}'`,
      '-frames:v', '1',
      maskPath
    ])

    const profiles: [number, number][] = [
      [10, 50],
      [8, 36],
      [6, 24],
      [5, 16]
    ]
    let webp: Buffer = Buffer.alloc(0)
    for (const [fps, qv] of profiles) {
      webp = await encodeAttempt(fps, qv, outputSeconds, maskSeconds)
      if (webp.length <= 880 * 1024) break
    }
    return webp
  } finally {
    await fs.unlink(inPath).catch(() => {})
    await fs.unlink(outPath).catch(() => {})
    await fs.unlink(maskPath).catch(() => {})
  }
}

/** Gambar apa pun → WebP 512×512 (center-crop, sudut membulat). */
export async function imageBufferToWebp(buffer: Buffer): Promise<Buffer> {
  try {
    const sharp = optionalRequire('sharp')
    const roundedMask = Buffer.from(
      `<svg width="512" height="512"><rect width="512" height="512" rx="${CORNER_RADIUS}" ry="${CORNER_RADIUS}" fill="#fff"/></svg>`
    )
    return await sharp(buffer, { animated: true })
      .rotate()
      .resize(512, 512, { fit: 'cover', position: 'center' })
      .composite([{ input: roundedMask, blend: 'dest-in' }])
      .webp({ quality: 82 })
      .toBuffer()
  } catch {
    const tmpId = randomBytes(6).toString('hex')
    const inPath = path.join(os.tmpdir(), `stk_img_${tmpId}.png`)
    const outPath = path.join(os.tmpdir(), `stk_img_out_${tmpId}.webp`)
    try {
      await fs.writeFile(inPath, buffer)
      await execFfmpeg([
        '-y',
        '-i', inPath,
        '-vf', `scale=512:512:force_original_aspect_ratio=increase,crop=512:512,format=rgba,setsar=1,geq=r='r(X,Y)':g='g(X,Y)':b='b(X,Y)':a='${roundedAlphaExpr()}'`,
        '-c:v', 'libwebp',
        '-lossless', '0',
        '-q:v', '80',
        '-an',
        outPath
      ])
      return await fs.readFile(outPath)
    } finally {
      await fs.unlink(inPath).catch(() => {})
      await fs.unlink(outPath).catch(() => {})
    }
  }
}

// ---------------------------------------------------------------------------
// EXIF stiker (node-webpmux opsional, fallback manipulasi chunk RIFF)
// ---------------------------------------------------------------------------

export function buildExifPayload(
  packname: string,
  author: string,
  emojis: string[] = ['🔊'],
  packId = 'com.yhmd.sticker'
): Buffer {
  const json = {
    'sticker-pack-id': packId,
    'sticker-pack-name': String(packname ?? ''),
    'sticker-pack-publisher': String(author ?? ''),
    emojis
  }
  const exifAttr = Buffer.from([
    0x49, 0x49, 0x2a, 0x00, 0x08, 0x00, 0x00, 0x00,
    0x01, 0x00, 0x41, 0x57, 0x07, 0x00, 0x00, 0x00,
    0x00, 0x00, 0x16, 0x00, 0x00, 0x00
  ])
  const jsonBuff = Buffer.from(JSON.stringify(json), 'utf-8')
  const exif = Buffer.concat([exifAttr, jsonBuff])
  exif.writeUIntLE(jsonBuff.length, 14, 4)
  return exif
}

export function injectExifRiffFallback(webpBuffer: Buffer, exifData: Buffer): Buffer {
  if (
    !Buffer.isBuffer(webpBuffer) ||
    webpBuffer.length < 16 ||
    webpBuffer.toString('ascii', 0, 4) !== 'RIFF' ||
    webpBuffer.toString('ascii', 8, 12) !== 'WEBP'
  ) {
    return webpBuffer
  }

  const chunks: { id: string; rawChunk: Buffer }[] = []
  let offset = 12
  let hasVp8x = false
  let isAnim = false

  while (offset + 8 <= webpBuffer.length) {
    const id = webpBuffer.toString('ascii', offset, offset + 4)
    const size = webpBuffer.readUInt32LE(offset + 4)
    const padded = size + (size % 2)
    const end = Math.min(webpBuffer.length, offset + 8 + padded)
    const rawChunk = Buffer.from(webpBuffer.subarray(offset, end))

    if (id === 'VP8X') hasVp8x = true
    if (id === 'ANIM' || id === 'ANMF') isAnim = true
    if (id !== 'EXIF') chunks.push({ id, rawChunk })

    offset = end
  }

  if (!hasVp8x) {
    const vp8x = Buffer.alloc(18)
    vp8x.write('VP8X', 0, 4, 'ascii')
    vp8x.writeUInt32LE(10, 4)
    vp8x[8] = 0x18
    vp8x.writeUIntLE(511, 12, 3)
    vp8x.writeUIntLE(511, 15, 3)
    chunks.unshift({ id: 'VP8X', rawChunk: vp8x })
  } else {
    const vp8xEntry = chunks.find((c) => c.id === 'VP8X')
    if (vp8xEntry && vp8xEntry.rawChunk.length >= 18) {
      vp8xEntry.rawChunk[8]! |= 0x08
      if (isAnim) vp8xEntry.rawChunk[8]! |= 0x02
    }
  }

  const padByte = exifData.length % 2 === 1 ? Buffer.from([0x00]) : Buffer.alloc(0)
  const exifHeader = Buffer.alloc(8)
  exifHeader.write('EXIF', 0, 4, 'ascii')
  exifHeader.writeUInt32LE(exifData.length, 4)
  chunks.push({ id: 'EXIF', rawChunk: Buffer.concat([exifHeader, exifData, padByte]) })

  const body = Buffer.concat(chunks.map((c) => c.rawChunk))
  const header = Buffer.alloc(12)
  header.write('RIFF', 0, 4, 'ascii')
  header.writeUInt32LE(body.length + 4, 4)
  header.write('WEBP', 8, 4, 'ascii')

  return Buffer.concat([header, body])
}

export async function addStickerExif(
  webpBuffer: Buffer,
  packname: string,
  author: string,
  emojis?: string[],
  packId?: string
): Promise<Buffer> {
  const exifData = buildExifPayload(packname, author, emojis, packId)
  try {
    const webpMod = optionalRequire('node-webpmux')
    const WebpImage = webpMod?.default?.Image || webpMod?.Image || webpMod?.default
    if (WebpImage) {
      const img = new WebpImage()
      await img.load(webpBuffer)
      img.exif = exifData
      return await img.save(null)
    }
  } catch {
    // node-webpmux tidak terpasang → fallback
  }
  return injectExifRiffFallback(webpBuffer, exifData)
}

export type StickerSourceKind = 'image' | 'video' | 'webp' | 'audio' | null

/** Konversi media sumber → WebP 512×512 (crop + rounded) lalu sisipkan EXIF. */
export async function buildStickerWithExif(
  buffer: Buffer,
  kind: StickerSourceKind,
  packname: string,
  author: string,
  seconds = 0
): Promise<Buffer> {
  let rawWebp = buffer
  if (kind === 'video') rawWebp = await videoBufferToAnimatedWebp(buffer, seconds)
  else if (kind === 'image') rawWebp = await imageBufferToWebp(buffer)
  return await addStickerExif(rawWebp, packname, author)
}
