/**
 * Deteksi & unduh media pesan WhatsApp (Baileys).
 *
 * Dipakai bersama oleh plugin audiosticker dan sticker.
 */

import {
  downloadContentFromMessage,
  downloadMediaMessage,
  getContentType,
  normalizeMessageContent,
  type proto,
  type WAMessage,
  type WASocket
} from 'baileys'
import type { Msg } from './serialize.js'

export const silentLogger = {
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

export type MediaKind = 'image' | 'video' | 'webp' | 'audio' | null

export interface MediaInfo {
  kind: MediaKind
  mime: string
  seconds: number
  mediaObj: any
  dlType: 'image' | 'video' | 'audio' | 'sticker' | 'document' | null
  isAnimated?: boolean
}

export const EMPTY_MEDIA: MediaInfo = { kind: null, mime: '', seconds: 0, mediaObj: null, dlType: null }

export function detectMediaInfo(content: proto.IMessage | null | undefined): MediaInfo {
  if (!content) return EMPTY_MEDIA
  const node = normalizeMessageContent(content) ?? content
  const mtype = getContentType(node) ?? ''
  const mediaObj: any = mtype ? (node as Record<string, any>)[mtype] : null
  if (!mediaObj) return EMPTY_MEDIA

  const mime = String(mediaObj.mimetype ?? '').toLowerCase()
  const seconds = Number(mediaObj.seconds ?? 0)

  switch (mtype) {
    case 'imageMessage':
      return { kind: 'image', mime: mime || 'image/jpeg', seconds: 0, mediaObj, dlType: 'image' }
    case 'videoMessage':
    case 'ptvMessage':
      return { kind: 'video', mime: mime || 'video/mp4', seconds, mediaObj, dlType: 'video' }
    case 'stickerMessage':
      return {
        kind: 'webp',
        mime: 'image/webp',
        seconds,
        mediaObj,
        dlType: 'sticker',
        isAnimated: Boolean(mediaObj.isAnimated)
      }
    case 'audioMessage':
      return { kind: 'audio', mime: mime || 'audio/mpeg', seconds, mediaObj, dlType: 'audio' }
    case 'documentMessage':
      if (/video/i.test(mime)) return { kind: 'video', mime, seconds, mediaObj, dlType: 'document' }
      if (/image/i.test(mime)) return { kind: 'image', mime, seconds: 0, mediaObj, dlType: 'document' }
      if (/audio|ogg|opus|mpeg|mp3|wav|m4a|aac/i.test(mime)) {
        return { kind: 'audio', mime, seconds, mediaObj, dlType: 'document' }
      }
      return EMPTY_MEDIA
    default:
      return EMPTY_MEDIA
  }
}

/** Pesan quoted diubah menjadi WAMessage sintetis agar bisa diunduh Baileys. */
export function quotedAsWAMessage(m: Msg): WAMessage {
  const q = m.quoted!
  return { key: q.key, message: q.raw, messageTimestamp: m.timestamp }
}

export async function downloadBuffer(sock: WASocket, raw: WAMessage, info: MediaInfo): Promise<Buffer | null> {
  if (info.mediaObj && info.dlType && (info.mediaObj.mediaKey || info.mediaObj.directPath || info.mediaObj.url)) {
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
