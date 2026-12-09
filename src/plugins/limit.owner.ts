/**
 * Name : Limit Command
 * Usage : .setlimit <jumlah> (global)
 *         .setlimit <jumlah> (reply/mention → khusus user itu)
 */

import { jidNormalizedUser } from 'baileys'
import {
  getDefaultLimit,
  getUserLimit,
  LIMIT_WINDOW_MS,
  setDefaultLimit,
  setUserLimit
} from '../core/limits.js'
import { definePlugin, type Ctx } from '../core/plugin.js'

const windowLabel = `${LIMIT_WINDOW_MS / 60_000} menit`
const num = (jid: string) => jid.split('@')[0]

export default definePlugin({
  commands: [
    {
      name: 'setlimit',
      description: 'Atur limit command: global, atau per user via reply/mention',
      usage: 'setlimit <jumlah>',
      owner: true,
      async run({ rt, m, args }: Ctx) {
        const target = m.quoted?.sender ?? m.mentionedJid[0]
        const jid = target ? jidNormalizedUser(target) : null
        const input = args[0]

        if (!input) {
          const lines = [`⚙️ Limit default: *${getDefaultLimit(rt.db)}* command / ${windowLabel}`]
          if (jid) {
            const override = getUserLimit(rt.db, [jid])
            lines.push(
              `👤 Override @${num(jid)}: ${override === null ? 'tidak ada (pakai default)' : `*${override}* command / ${windowLabel}`}`
            )
          }
          lines.push('', 'Contoh: .setlimit 30', 'Reply/mention user untuk mengatur limit dia saja.')
          await m.reply(lines.join('\n'))
          return
        }

        const value = Number(input)
        if (!Number.isInteger(value) || value < 1) {
          await m.reply('❌ Limit harus angka bulat ≥ 1. Contoh: .setlimit 30')
          return
        }

        if (jid) {
          setUserLimit(rt.db, jid, value)
          await m.send({
            text: `✅ Limit @${num(jid)} diatur ke *${value}* command / ${windowLabel}.`,
            mentions: [jid]
          })
        } else {
          setDefaultLimit(rt.db, value)
          await m.reply(`✅ Limit default diatur ke *${value}* command / ${windowLabel}.`)
        }
      }
    }
  ]
})
