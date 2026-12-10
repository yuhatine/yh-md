/**
 * Image Converter (.imgconv)
 *
 * Reply gambar apa pun dengan `.imgconv <format>`, atau
 * `.imgconv <url> | <format>`. Konversi sepenuhnya lewat ImageMagick,
 * tanpa API pihak ketiga.
 */

import { execFile } from 'node:child_process'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'
import { normalizeMessageContent } from 'baileys'
import { detectMediaInfo, downloadBuffer, EMPTY_MEDIA, quotedAsWAMessage, type MediaInfo } from '../core/media.js'
import { definePlugin } from '../core/plugin.js'

const execFileAsync = promisify(execFile)

/** Binary ImageMagick (bisa dioverride lewat environment MAGICK_PATH). */
export const MAGICK = process.env.MAGICK_PATH || 'convert'

const MAX_INPUT_BYTES = 20 * 1024 * 1024
const MAX_OUTPUT_BYTES = 64 * 1024 * 1024
const FETCH_TIMEOUT_MS = 30_000
const EXEC_MAX_BUFFER = 16 * 1024 * 1024

/** Format output yang didukung: mime, nama format ImageMagick, dan cara kirim. */
export const FORMATS: Record<string, { mime: string; im: string; image: boolean }> = {
  jpg: { mime: 'image/jpeg', im: 'JPEG', image: true },
  jpeg: { mime: 'image/jpeg', im: 'JPEG', image: true },
  png: { mime: 'image/png', im: 'PNG', image: true },
  webp: { mime: 'image/webp', im: 'WEBP', image: true },
  gif: { mime: 'image/gif', im: 'GIF', image: false },
  bmp: { mime: 'image/bmp', im: 'BMP', image: false },
  tiff: { mime: 'image/tiff', im: 'TIFF', image: false },
  tif: { mime: 'image/tiff', im: 'TIFF', image: false },
  ico: { mime: 'image/x-icon', im: 'ICO', image: false },
  avif: { mime: 'image/avif', im: 'AVIF', image: false },
  heic: { mime: 'image/heic', im: 'HEIC', image: false },
  jp2: { mime: 'image/jp2', im: 'JP2', image: false },
  tga: { mime: 'image/x-tga', im: 'TGA', image: false },
  dds: { mime: 'image/vnd-ms.dds', im: 'DDS', image: false },
  pdf: { mime: 'application/pdf', im: 'PDF', image: false }
}

/** Format yang mempertahankan semua frame (animasi). */
const MULTI_FRAME = new Set(['gif', 'webp', 'avif'])

export interface ImgRequest {
  format: string
  url?: string
}

/** Parse teks command: "<format>" atau "<url> | <format>". */
export function parseRequest(text: string): ImgRequest | null {
  const raw = text.trim()
  if (!raw) return null
  const pipe = raw.indexOf('|')
  if (pipe >= 0) {
    const url = raw.slice(0, pipe).trim()
    const format = raw.slice(pipe + 1).trim().toLowerCase().replace(/^\./, '')
    if (!url || !format) return null
    return { url, format }
  }
  const format = raw.split(/\s+/)[0]!.toLowerCase().replace(/^\./, '')
  return format ? { format } : null
}

/** Normalisasi target: JID apa adanya, atau nomor → @s.whatsapp.net. */
export function targetJid(target: string): string {
  const t = target.trim()
  if (t.includes('@')) return t
  return `${t.replace(/\D/g, '')}@s.whatsapp.net`
}

/** Validasi format terhadap daftar dukungan dan kemampuan ImageMagick di server. */
export async function assertFormat(format: string): Promise<{ mime: string; im: string; image: boolean }> {
  const meta = FORMATS[format]
  if (!meta) {
    throw new Error(`Format tidak didukung: ${format}. Pilihan: ${Object.keys(FORMATS).join(', ')}`)
  }
  const { stdout } = await execFileAsync(MAGICK, ['-list', 'format'], { maxBuffer: EXEC_MAX_BUFFER })
  const writable = stdout.split('\n').some((line) => {
    // Baris bisa punya kolom module ("WEBP* WEBP rw+") atau tidak ("AVIF rw+").
    const match = /^\s*([A-Z0-9]+)\*?\s+([A-Za-z0-9-]+)\s+([rw+@-]+)/.exec(line)
    const loose = /^\s*([A-Z0-9]+)\*?\s+([rw+@-]+)/.exec(line)
    if (!match && !loose) return false
    const names = match
      ? [match[1]!.toLowerCase(), match[2]!.toLowerCase()]
      : [loose![1]!.toLowerCase()]
    const modes = match ? match[3]! : loose![2]!
    return names.includes(meta.im.toLowerCase()) && /[w+]/.test(modes)
  })
  if (!writable) throw new Error(`ImageMagick di server ini tidak bisa menulis format ${format}.`)
  return meta
}

/** Unduh gambar dari URL (http/https saja). */
export async function fetchImage(url: string): Promise<Buffer> {
  let parsed: URL
  try {
    parsed = new URL(url)
  } catch {
    throw new Error('URL tidak valid.')
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('URL harus http atau https.')
  }

  const res = await fetch(parsed, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS), redirect: 'follow' })
  if (!res.ok) throw new Error(`Gagal mengunduh gambar (HTTP ${res.status}).`)
  const declared = Number(res.headers.get('content-length') ?? 0)
  if (declared > MAX_INPUT_BYTES) throw new Error('Gambar dari URL terlalu besar (maks 20 MB).')
  const buf = Buffer.from(await res.arrayBuffer())
  if (!buf.length) throw new Error('URL mengembalikan data kosong.')
  if (buf.length > MAX_INPUT_BYTES) throw new Error('Gambar dari URL terlalu besar (maks 20 MB).')
  return buf
}

export interface ConvertResult {
  buf: Buffer
  format: string
  mime: string
  image: boolean
  /** format asal hasil deteksi ImageMagick, mis. "JPEG" */
  from: string
}

/** Konversi buffer gambar ke format tujuan memakai ImageMagick. */
export async function convertImage(input: Buffer, format: string): Promise<ConvertResult> {
  const meta = await assertFormat(format)
  if (!input.length) throw new Error('Gambar kosong.')
  if (input.length > MAX_INPUT_BYTES) throw new Error('Gambar terlalu besar (maks 20 MB).')

  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'imgconv_'))
  try {
    const inPath = path.join(dir, 'input')
    const outPath = path.join(dir, `output.${format}`)
    await fs.writeFile(inPath, input)

    // Pastikan input benar-benar gambar yang bisa dibaca (bukan video/teks/pdf).
    let from = ''
    try {
      const probe = await execFileAsync(MAGICK, [`${inPath}[0]`, '-format', '%m', 'info:'], {
        maxBuffer: EXEC_MAX_BUFFER
      })
      from = probe.stdout.trim().toUpperCase()
    } catch (err) {
      const msg = String((err as { stderr?: string }).stderr ?? (err as Error).message ?? '')
      if (/policy|not authorized/i.test(msg)) throw new Error('ImageMagick menolak format input ini (policy).')
      throw new Error('Input bukan gambar yang didukung ImageMagick.')
    }
    if (!from || from === 'PDF' || from === 'MP4') throw new Error('Hanya file gambar yang bisa dikonversi.')

    const spec = MULTI_FRAME.has(format) ? inPath : `${inPath}[0]`
    await execFileAsync(MAGICK, [spec, '-auto-orient', '-strip', outPath], { maxBuffer: EXEC_MAX_BUFFER })

    const buf = await fs.readFile(outPath)
    if (!buf.length) throw new Error('ImageMagick menghasilkan file kosong.')
    if (buf.length > MAX_OUTPUT_BYTES) throw new Error('Hasil konversi terlalu besar (maks 64 MB).')

    return { buf, format, mime: meta.mime, image: meta.image, from }
  } finally {
    await fs.rm(dir, { recursive: true, force: true }).catch(() => undefined)
  }
}

const isImageInfo = (info: MediaInfo): boolean => info.kind === 'image' || info.kind === 'webp'

export default definePlugin({
  commands: [
    {
      name: 'imgconv',
      aliases: ['toimg'],
      description: 'Konversi gambar ke format lain (reply gambar / URL)',
      usage: 'imgconv <format> | imgconv <url> | <format>',
      details: ['Contoh: .imgconv png', 'Contoh: .imgconv https://contoh.com/foto.jpg | webp'],
      async run({ sock, rt, m, text, prefix, command }) {
        const req = parseRequest(text)
        if (!req) {
          await m.reply(
            `🖼️ *IMG CONVERT* ✦\n\n` +
              `Reply gambar dengan \`${prefix}${command} <format>\`.\n` +
              `Atau: \`${prefix}${command} <url> | <format>\`.\n` +
              `Format: ${Object.keys(FORMATS).join(', ')}`
          )
          return
        }

        const ownInfo = detectMediaInfo(normalizeMessageContent(m.raw.message))
        const quotedInfo = m.quoted ? detectMediaInfo(m.quoted.message) : EMPTY_MEDIA

        await m.react('⏳').catch(() => undefined)
        try {
          let input: Buffer | null = null
          if (req.url) {
            input = await fetchImage(req.url)
          } else if (m.quoted && isImageInfo(quotedInfo)) {
            input = await downloadBuffer(sock, quotedAsWAMessage(m), quotedInfo)
          } else if (isImageInfo(ownInfo)) {
            input = await downloadBuffer(sock, m.raw, ownInfo)
          }

          if (!input?.length) {
            throw new Error('Tidak ada gambar. Reply sebuah gambar atau sertakan URL gambar.')
          }

          const result = await convertImage(input, req.format)
          const caption =
            `🖼️ *${result.from || 'GAMBAR'} → ${result.format.toUpperCase()}*\n` +
            `${(result.buf.length / 1024).toFixed(1)} KB`

          if (result.image) {
            await m.send({ image: result.buf, caption })
          } else {
            await m.send({
              document: result.buf,
              mimetype: result.mime,
              fileName: `imgconv.${result.format}`,
              caption
            })
          }
          await m.react('✅').catch(() => undefined)
        } catch (err) {
          rt.logger.error({ err }, 'Imgconv gagal')
          await m.react('❌').catch(() => undefined)
          await m.reply(`❌ Gagal konversi: ${(err as Error)?.message ?? String(err)}`)
        }
      }
    }
  ]
})

/** Diekspor untuk pengujian lokal (bukan bagian dari API plugin). */
export const __test = { parseRequest }
