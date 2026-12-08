/**
 * To URL (Upload ke CDN)
 *
 * Reply sebuah file/media dengan `.tourl` → bot mengunduh media tersebut,
 * mengunggahnya ke CDN, lalu membalas dengan link yang dihasilkan.
 *
 * CDN: https://cdn.yuhatine.cyou
 *   curl -i -F file=@<file> https://cdn.yuhatine.cyou
 */

import { execFile } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'
import {
  downloadContentFromMessage,
  downloadMediaMessage,
  getContentType,
  normalizeMessageContent,
  type proto,
  type WAMessage,
  type WASocket
} from 'baileys'
import { definePlugin, type Command } from '../core/plugin.js'
import type { Msg } from '../core/serialize.js'

const execFileAsync = promisify(execFile)

const CDN_URL = 'https://cdn.yuhatine.cyou'
const CDN_UPLOAD_URL = `${CDN_URL}/upload`
const MAX_UPLOAD_BYTES = 50 * 1024 * 1024

const silentLogger = {
  level: 'silent',
  info() {},
  error() {},
  warn() {},
  debug() {},
  trace() {},
  child() {
    return silentLogger
  }
}

// ---------------------------------------------------------------------------
// Deteksi & unduh file
// ---------------------------------------------------------------------------

type DownloadType = 'image' | 'video' | 'audio' | 'sticker' | 'document'

interface FileInfo {
  mediaObj: any
  dlType: DownloadType
  mime: string
  fileName: string
}

function detectFile(content: proto.IMessage | null | undefined): FileInfo | null {
  if (!content) return null
  const node = normalizeMessageContent(content) ?? content
  const mtype = getContentType(node) ?? ''
  const mediaObj: any = mtype ? (node as Record<string, any>)[mtype] : null
  if (!mediaObj) return null

  const mime = String(mediaObj.mimetype ?? '').toLowerCase()

  switch (mtype) {
    case 'imageMessage':
      return { mediaObj, dlType: 'image', mime: mime || 'image/jpeg', fileName: '' }
    case 'videoMessage':
    case 'ptvMessage':
      return { mediaObj, dlType: 'video', mime: mime || 'video/mp4', fileName: '' }
    case 'audioMessage':
      return { mediaObj, dlType: 'audio', mime: mime || 'audio/mpeg', fileName: '' }
    case 'stickerMessage':
      return { mediaObj, dlType: 'sticker', mime: 'image/webp', fileName: '' }
    case 'documentMessage':
      return {
        mediaObj,
        dlType: 'document',
        mime: mime || 'application/octet-stream',
        fileName: String(mediaObj.fileName ?? '')
      }
    default:
      return null
  }
}

/** Pesan quoted diubah menjadi WAMessage sintetis agar bisa diunduh Baileys. */
function quotedAsWAMessage(m: Msg): WAMessage {
  const q = m.quoted!
  return { key: q.key, message: q.raw, messageTimestamp: m.timestamp }
}

async function downloadBuffer(sock: WASocket, raw: WAMessage, info: FileInfo): Promise<Buffer | null> {
  if (info.mediaObj && (info.mediaObj.mediaKey || info.mediaObj.directPath || info.mediaObj.url)) {
    try {
      const stream = await downloadContentFromMessage(info.mediaObj, info.dlType)
      const chunks: Buffer[] = []
      for await (const chunk of stream) chunks.push(chunk as Buffer)
      const buf = Buffer.concat(chunks)
      if (buf.length) return buf
    } catch {
      // lanjut ke cara kedua
    }
  }

  try {
    const buf = await downloadMediaMessage(raw, 'buffer', {}, {
      logger: silentLogger as never,
      reuploadRequest: (msg) => sock.updateMediaMessage(msg)
    })
    if (buf?.length) return buf
  } catch {
    // gagal juga → null
  }

  return null
}

function extFromMime(mime: string, fileName = ''): string {
  const fromName = path.extname(fileName).slice(1).toLowerCase()
  if (fromName && /^[a-z0-9]{1,8}$/.test(fromName)) return fromName
  const map: Record<string, string> = {
    'image/jpeg': 'jpg',
    'image/png': 'png',
    'image/gif': 'gif',
    'image/webp': 'webp',
    'video/mp4': 'mp4',
    'audio/mpeg': 'mp3',
    'audio/ogg': 'ogg',
    'audio/mp4': 'm4a',
    'audio/wav': 'wav',
    'application/pdf': 'pdf'
  }
  return map[mime.split(';')[0]!.trim().toLowerCase()] ?? 'bin'
}

// ---------------------------------------------------------------------------
// Upload & parsing respons CDN
// ---------------------------------------------------------------------------

function extractLink(response: string): string | null {
  const sep = response.indexOf('\r\n\r\n')
  const sepAlt = response.indexOf('\n\n')
  const body = sep >= 0 ? response.slice(sep + 4) : sepAlt >= 0 ? response.slice(sepAlt + 2) : response
  const headers = body === response ? '' : response.slice(0, response.length - body.length)
  const trimmed = body.trim()

  // Header Location (mis. redirect)
  const location = headers.match(/^location:\s*(\S+)$/im)?.[1]
  if (location) return location

  // Body JSON: cari field url/link/file/path/src (termasuk nested)
  try {
    const parsed = JSON.parse(trimmed)
    const stack: unknown[] = [parsed]
    while (stack.length) {
      const cur = stack.pop()
      if (!cur || typeof cur !== 'object') continue
      for (const [k, v] of Object.entries(cur as Record<string, unknown>)) {
        if (typeof v === 'string' && /^(https?:\/\/|\/)\S+$/i.test(v) && /url|link|file|path|src/i.test(k)) {
          return v.startsWith('/') ? CDN_URL + v : v
        }
        if (v && typeof v === 'object') stack.push(v)
      }
    }
  } catch {
    // bukan JSON → lanjut regex
  }

  // Body teks biasa: URL absolut, lalu path relatif
  const abs = trimmed.match(/https?:\/\/[^\s"'<>\\]+/i)
  if (abs) return abs[0]
  if (trimmed.startsWith('/')) return CDN_URL + trimmed.split(/\s/)[0]!

  return null
}

// ---------------------------------------------------------------------------
// Command
// ---------------------------------------------------------------------------

const tourl: Command = {
  name: 'tourl',
  description: 'Upload media yang di-reply ke CDN, hasilnya link',
  usage: 'tourl',
  async run({ sock, rt, m, prefix }) {
    if (!m.quoted) {
      return void (await m.reply(`🖇️ Reply sebuah file/media dengan \`${prefix}tourl\` untuk mendapatkan link CDN.`))
    }

    const info = detectFile(m.quoted.message)
    if (!info) {
      return void (await m.reply('⚠️ Media yang di-reply tidak didukung. Kirim gambar, video, audio, stiker, atau dokumen.'))
    }

    await m.react('⏳').catch(() => undefined)

    const ext = extFromMime(info.mime, info.fileName)
    const tmpPath = path.join(os.tmpdir(), `tourl_${randomBytes(6).toString('hex')}.${ext}`)

    try {
      const buffer = await downloadBuffer(sock, quotedAsWAMessage(m), info)
      if (!buffer?.length) throw new Error('Gagal mengunduh media.')
      if (buffer.length > MAX_UPLOAD_BYTES) throw new Error('File terlalu besar (maks 64 MB).')

      await fs.writeFile(tmpPath, buffer)

      const { stdout } = await execFileAsync(
        'curl',
        ['-i', '-sS', '-F', `file=@${tmpPath}`, CDN_UPLOAD_URL],
        { timeout: 120_000, maxBuffer: 10 * 1024 * 1024 }
      )

      const link = extractLink(stdout)
      if (!link) throw new Error('CDN tidak mengembalikan link yang bisa dikenali.')

      await m.react('✅').catch(() => undefined)
      await m.reply(`🔗 *Link CDN:*\n${link}`)
    } catch (err) {
      rt.logger.error({ err }, 'Upload CDN gagal')
      await m.react('❌').catch(() => undefined)
      await m.reply(`❌ Upload gagal: ${(err as Error)?.message ?? String(err)}`)
    } finally {
      await fs.unlink(tmpPath).catch(() => {})
    }
  }
}

export default definePlugin({ commands: [tourl] })

/** Diekspor untuk pengujian lokal (bukan bagian dari API plugin). */
export const __test = { extractLink, extFromMime }
