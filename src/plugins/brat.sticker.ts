/**
 * Brat Sticker (.brat & .bratvid)
 *
 * Membuat stiker bergaya brat dari teks memakai brat-canvas:
 * - .brat    → stiker statis (PNG → WebP 512×512)
 * - .bratvid → stiker animasi (MP4 → WebP animasi)
 *
 * Hasil memakai pipeline yang sama dengan Audio Sticker:
 * 512×512 center-crop, sudut sedikit membulat, dan EXIF pack Yh-MD.
 */

import { bratGen } from 'brat-canvas'
import { bratVid } from 'brat-canvas/video'
import { definePlugin, type Command } from '../core/plugin.js'
import { addStickerExif, imageBufferToWebp, videoBufferToAnimatedWebp } from '../core/sticker.js'

const MAX_TEXT = 500
const BRAT_EMOJIS = ['💬']

const helpText = (prefix: string): string =>
  `✦ *BRAT STICKER* ✦\n\n` +
  `• \`${prefix}brat <teks>\` → stiker statis\n` +
  `• \`${prefix}bratvid <teks>\` → stiker animasi\n\n` +
  `Contoh: \`${prefix}brat halo dunia\``

function createBratCommand(name: string, animated: boolean, description: string): Command {
  return {
    name,
    description,
    usage: `${name} <teks>`,
    async run({ rt, m, text, prefix }) {
      const value = text.trim()
      if (!value) return void (await m.reply(helpText(prefix)))
      if (value.length > MAX_TEXT) {
        return void (await m.reply(`⚠️ Teks maksimal *${MAX_TEXT} karakter*.`))
      }

      const packname = rt.config.bot.name
      const author = m.pushName || packname

      await m.react('⏳').catch(() => undefined)
      try {
        const webp = animated
          ? await addStickerExif(await videoBufferToAnimatedWebp(await bratVid(value, { outputFormat: 'mp4' })), packname, author, BRAT_EMOJIS)
          : await addStickerExif(await imageBufferToWebp(await bratGen(value)), packname, author, BRAT_EMOJIS)
        await m.send({ sticker: webp })
        await m.react('✅').catch(() => undefined)
      } catch (err) {
        rt.logger.error({ err }, animated ? 'Brat video gagal' : 'Brat gagal')
        await m.react('❌').catch(() => undefined)
        await m.reply(`❌ Gagal membuat stiker brat: ${(err as Error)?.message ?? String(err)}`)
      }
    }
  }
}

export default definePlugin({
  commands: [
    createBratCommand('brat', false, 'Stiker brat dari teks'),
    createBratCommand('bratvid', true, 'Stiker brat animasi dari teks')
  ]
})
