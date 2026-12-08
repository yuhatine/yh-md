/**
 * Sticker (.sticker / .s / .stc)
 *
 * Reply gambar, GIF, WebP, atau video → stiker 512×512
 * (center-crop, sudut sedikit membulat, EXIF pack Yh-MD).
 */

import { normalizeMessageContent } from 'baileys'
import { detectMediaInfo, downloadBuffer, EMPTY_MEDIA, quotedAsWAMessage, type MediaInfo } from '../core/media.js'
import { definePlugin, type Command } from '../core/plugin.js'
import type { Msg } from '../core/serialize.js'
import { buildStickerWithExif, isWebpAnimated } from '../core/sticker.js'

interface Visual {
  raw: Msg['raw']
  info: MediaInfo
}

const isVisual = (info: MediaInfo): boolean =>
  info.kind === 'image' || info.kind === 'video' || info.kind === 'webp'

/** Media visual dari pesan quoted lebih diutamakan daripada media di pesan command. */
function pickVisual(m: Msg, ownInfo: MediaInfo, quotedInfo: MediaInfo): Visual | null {
  if (m.quoted && isVisual(quotedInfo)) return { raw: quotedAsWAMessage(m), info: quotedInfo }
  if (isVisual(ownInfo)) return { raw: m.raw, info: ownInfo }
  return null
}

const sticker: Command = {
  name: 'sticker',
  aliases: ['s', 'stc'],
  description: 'Ubah gambar/GIF/WebP/video menjadi stiker',
  usage: 'sticker [pack|author]',
  async run({ sock, rt, m, text, prefix, command }) {
    const ownInfo = detectMediaInfo(normalizeMessageContent(m.raw.message))
    const quotedInfo = m.quoted ? detectMediaInfo(m.quoted.message) : EMPTY_MEDIA
    const visual = pickVisual(m, ownInfo, quotedInfo)

    if (!visual) {
      return void (await m.reply(
        `✦ *STICKER* ✦\n\n` +
          `Reply gambar, GIF, WebP, atau video dengan \`${prefix}${command}\`.\n` +
          `Custom pack: \`${prefix}${command} Pack|Author\``
      ))
    }

    const rest = text.trim()
    const [customPack, customAuth] = rest.includes('|') ? rest.split('|').map((s) => s.trim()) : [rest, '']
    const packname = customPack || rt.config.bot.name
    const author = customAuth || m.pushName || rt.config.bot.name

    await m.react('⏳').catch(() => undefined)
    try {
      const data = await downloadBuffer(sock, visual.raw, visual.info)
      if (!data?.length) throw new Error('Gagal mengunduh media.')

      const webp = await buildStickerWithExif(data, visual.info.kind, packname, author, visual.info.seconds)
      await m.send({ sticker: webp, isAnimated: isWebpAnimated(webp) })
      await m.react('✅').catch(() => undefined)
    } catch (err) {
      rt.logger.error({ err }, 'Sticker gagal')
      await m.react('❌').catch(() => undefined)
      await m.reply(`❌ Gagal membuat stiker: ${(err as Error)?.message ?? String(err)}`)
    }
  }
}

export default definePlugin({ commands: [sticker] })

/** Diekspor untuk pengujian lokal (bukan bagian dari API plugin). */
export const __test = { pickVisual }
