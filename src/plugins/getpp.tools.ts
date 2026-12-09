/**
 * Name : Get Profile Picture
 * Usage : .getpp (reply pesan / mention / nomor)
 * Alias : .pp
 */

import { jidNormalizedUser } from 'baileys'
import { definePlugin, type Ctx } from '../core/plugin.js'
import type { Msg } from '../core/serialize.js'

const PN = '@s.whatsapp.net'

/** Target getpp: quoted → mention → argumen nomor. */
export function resolveTarget(m: Msg, arg?: string): string | null {
  if (m.quoted?.sender) return jidNormalizedUser(m.quoted.sender)
  if (m.mentionedJid.length) return jidNormalizedUser(m.mentionedJid[0]!)
  const digits = String(arg ?? '').replace(/\D/g, '')
  if (digits.length >= 8) return `${digits}${PN}`
  return null
}

export const __test = { resolveTarget }

export default definePlugin({
  commands: [
    {
      name: 'getpp',
      aliases: ['pp'],
      description: 'Ambil foto profil user (reply / mention / nomor)',
      usage: 'getpp [nomor]',
      async run({ sock, m, args }: Ctx) {
        const target = resolveTarget(m, args[0])
        if (!target) {
          await m.reply(
            `🖼️ *GET PROFIL PICTURE*\n\nReply pesan orangnya, mention dia, atau ketik nomor.\nContoh: .getpp 6281234567890`
          )
          return
        }

        const url = await sock.profilePictureUrl(target, 'image', 10_000).catch(() => undefined)
        if (!url) {
          await m.reply('❌ Foto profil tidak ditemukan (mungkin disembunyikan atau akun tidak ada).')
          return
        }

        await m.send({
          image: { url },
          caption: `🖼️ Foto profil @${target.split('@')[0]}`
        })
      }
    }
  ]
})
