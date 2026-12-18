/**
 * Name : Power Switch (owner)
 * Usage : .on
 *         .off
 * .off = bot berhenti merespon command apa pun (admin & owner ikut diabaikan),
 *        hanya .on/.off yang tetap bisa dipakai owner.
 * Status disimpan di tabel settings ("enabled") sehingga mati setelah restart.
 */

import { definePlugin, type Command } from '../core/plugin.js'

const on: Command = {
  name: 'on',
  description: 'Nyalakan bot — bot kembali merespon command',
  owner: true,
  async run({ rt, m }) {
    if (rt.enabled) {
      return void (await m.reply('✅ Bot sudah dalam keadaan nyala.'))
    }
    rt.enabled = true
    await m.reply('✅ *Bot nyala* — bot akan merespon semua command lagi.')
  }
}

const off: Command = {
  name: 'off',
  description: 'Matikan bot — bot berhenti merespon command apa pun (kecuali .on/.off untuk owner)',
  owner: true,
  async run({ rt, m }) {
    if (!rt.enabled) {
      return void (await m.reply('🛑 Bot sudah mati. Nyalakan lagi: .on'))
    }
    rt.enabled = false
    await m.reply(
      '🛑 *Bot mati* — bot berhenti merespon command apa pun. Admin & owner juga tidak dilayani.\n\nOwner masih bisa: .on / .off'
    )
  }
}

export default definePlugin({ commands: [on, off] })
