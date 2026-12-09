/**
 * Name : Group Status
 * Usage : .upsw <teks> | kirim/reply media (+ caption)
 * Alias : .gs .statusgrup
 */

import {
  generateWAMessageContent,
  generateWAMessageFromContent,
  jidNormalizedUser,
  type AnyMessageContent,
  type proto,
  type WAMessage,
  type WASocket
} from 'baileys'
import { randomBytes } from 'node:crypto'
import { detectMediaInfo, downloadBuffer, quotedAsWAMessage, type MediaInfo } from '../core/media.js'
import { definePlugin, type Ctx } from '../core/plugin.js'

/** Tandai konten group status (contextInfo.isGroupStatus). */
export function markGroupStatus(message: proto.IMessage): proto.IMessage {
  const out: proto.IMessage = { ...message }
  const key = (Object.keys(out) as (keyof proto.IMessage)[]).find((k) => {
    const v = out[k]
    return k !== 'messageContextInfo' && v && typeof v === 'object'
  })
  if (!key) return out

  const content = { ...(out[key] as Record<string, any>) } as Record<string, any>
  content.contextInfo = { ...(content.contextInfo ?? {}), isGroupStatus: true }
  return { ...out, [key]: content }
}

/** Kirim Group Status (status yang hanya terlihat di satu grup). */
export async function sendGroupStatus(
  sock: WASocket,
  jid: string,
  content: AnyMessageContent
): Promise<WAMessage> {
  const inner = await generateWAMessageContent(content, { upload: sock.waUploadToServer })
  const marked = markGroupStatus(inner)
  const wrapped = generateWAMessageFromContent(
    jid,
    {
      groupStatusMessageV2: { message: marked },
      messageContextInfo: { messageSecret: randomBytes(32) }
    },
    { userJid: jidNormalizedUser(sock.user?.id ?? '') }
  )
  await sock.relayMessage(jid, wrapped.message!, { messageId: wrapped.key.id! })
  return wrapped
}

/** Susun konten status dari teks dan/atau media (buffer). */
export function buildStatusContent(
  media: { info: MediaInfo; buffer: Buffer } | null,
  caption: string
): AnyMessageContent | null {
  const text = caption.trim()
  if (!media) return text ? { text } : null

  const { info, buffer } = media
  switch (info.kind) {
    case 'image':
      return { image: buffer, mimetype: info.mime, caption: text || undefined }
    case 'video':
      return {
        video: buffer,
        mimetype: info.mime,
        caption: text || undefined,
        gifPlayback: Boolean((info.mediaObj as { gifPlayback?: boolean })?.gifPlayback)
      }
    case 'audio':
      return { audio: buffer, mimetype: info.mime, ptt: Boolean((info.mediaObj as { ptt?: boolean })?.ptt) }
    default:
      return null
  }
}

export const __test = { markGroupStatus, sendGroupStatus, buildStatusContent }

export default definePlugin({
  commands: [
    {
      name: 'upsw',
      aliases: ['gs', 'statusgrup'],
      description: 'Unggah Group Status (teks, media, atau keduanya)',
      usage: 'upsw <teks> | (reply/kirim media) upsw [caption]',
      group: true,
      async run({ sock, m, text }: Ctx) {
        const own = detectMediaInfo(m.raw.message)
        const quoted = m.quoted ? detectMediaInfo(m.quoted.message) : null
        const info = own.kind ? own : quoted?.kind ? quoted : null

        if (!info && !text.trim()) {
          await m.reply(
            `📣 *GROUP STATUS*\n\n• Teks: .upsw Halo grup!\n• Media: kirim/reply foto/video/audio + .upsw [caption]\n• Keduanya: caption jadi teks status`
          )
          return
        }

        if (own.kind === 'webp' || quoted?.kind === 'webp') {
          await m.reply('❌ Stiker belum didukung untuk Group Status.')
          return
        }

        let media: { info: MediaInfo; buffer: Buffer } | null = null
        if (info) {
          const buffer = await downloadBuffer(sock, info === own ? m.raw : quotedAsWAMessage(m), info)
          if (!buffer?.length) {
            await m.reply('❌ Media gagal diunduh.')
            return
          }
          media = { info, buffer }
        }

        const content = buildStatusContent(media, text)
        if (!content) {
          await m.reply('❌ Tidak ada teks atau media yang bisa dijadikan status.')
          return
        }

        await m.react('⏳')
        try {
          await sendGroupStatus(sock, m.chat, content)
          await m.react('✅')
        } catch (err) {
          await m.react('❌')
          await m.reply(`❌ Gagal mengunggah Group Status:\n${(err as Error).message}`)
        }
      }
    }
  ]
})
