import os from 'node:os'
import { definePlugin, type Command } from '../core/plugin.js'
import { capitalize, formatBytes, formatDuration, greeting, readPackageInfo } from '../core/utils.js'

const box = (title: string, lines: string[]) =>
  [`╭─〔 *${title}* 〕`, ...lines.map((l) => `│ ${l}`), '╰────────────'].join('\n')

const menu: Command = {
  name: 'menu',
  description: 'Tampilkan daftar command',
  usage: 'menu [kategori|all]',
  async run({ rt, m, prefix, text }) {
    const { config } = rt
    const categories = rt.registry.categories()
    const filter = text.trim().toLowerCase()

    const header = box(config.bot.name, [
      `${greeting(config.timezone)}, ${m.pushName || 'kak'}!`,
      `Mode   : ${capitalize(rt.mode)}`,
      `Bot    : ${rt.enabled ? 'On' : 'Off'}`,
      `Prefix : ${config.prefixes.join('  ')}`,
      `Uptime : ${formatDuration(rt.uptime)}`
    ])

    // Tanpa argumen: ringkas, hanya daftar kategori.
    if (!filter) {
      const lines = [...categories].map(
        ([category, entries]) => `• ${prefix}menu ${category.toLowerCase()}  (${entries.length} command)`
      )
      await m.reply(
        [
          header,
          box('Kategori', lines),
          `_Ketik ${prefix}menu <kategori> untuk membuka satu kategori, atau ${prefix}menu all untuk semua command._`
        ].join('\n\n')
      )
      return
    }

    const blocks: string[] = []
    for (const [category, entries] of categories) {
      if (filter !== 'all' && category.toLowerCase() !== filter) continue
      blocks.push(
        box(
          category,
          entries.map((e) => `• ${prefix}${e.command.name}${e.command.owner ? ' 👑' : ''}`)
        )
      )
    }

    if (blocks.length === 0) {
      const names = [...categories.keys()].map((c) => `${prefix}menu ${c.toLowerCase()}`).join(', ')
      return void (await m.reply(`Kategori "${filter}" tidak ada.\nKategori: ${names}`))
    }

    const footer = `_Ketik ${prefix}help <command> untuk detail._`
    await m.reply([header, ...blocks, footer].join('\n\n'))
  }
}

const ping: Command = {
  name: 'ping',
  description: 'Cek kecepatan respon bot',
  async run({ sock, m }) {
    const start = Date.now()
    const sent = await m.reply('🏓 Pinging...')
    const latency = Date.now() - start
    if (sent) {
      await sock.sendMessage(m.chat, { text: `🏓 *Pong!* ${latency} ms`, edit: sent.key })
    }
  }
}

const status: Command = {
  name: 'status',
  description: 'Status bot saat ini',
  async run({ rt, m }) {
    const { config } = rt
    const stats = rt.db.stats()
    const plugins = new Set(rt.registry.all().map((e) => e.plugin)).size
    const top = stats.top.map((t) => `${t.command} (${t.count})`).join(', ') || '-'
    await m.reply(
      box('Status', [
        `Bot       : ${config.bot.name}`,
        `Koneksi   : ${rt.connectedAt ? `online ${formatDuration(Date.now() - rt.connectedAt)}` : 'offline'}`,
        `Uptime    : ${formatDuration(rt.uptime)}`,
        `Mode      : ${capitalize(rt.mode)}`,
        `Bot       : ${rt.enabled ? 'On' : 'Off'}`,
        `Pairing   : ${config.pairing.type === 'qr' ? 'QR' : 'Phone number'}`,
        `Plugin    : ${plugins} (${rt.registry.all().length} command)`,
        `User      : ${stats.users}`,
        `Eksekusi  : ${stats.commands}`,
        `Terpopuler: ${top}`,
        `WA Web    : ${rt.waVersion?.join('.') ?? 'default'}`
      ])
    )
  }
}

const server: Command = {
  name: 'server',
  description: 'Informasi server tempat bot berjalan',
  async run({ m }) {
    const cpus = os.cpus()
    const total = os.totalmem()
    const free = os.freemem()
    const mem = process.memoryUsage()
    const load = os.loadavg().map((n) => n.toFixed(2)).join(' / ')
    await m.reply(
      box('Server', [
        `OS      : ${os.type()} ${os.release()} (${os.arch()})`,
        `CPU     : ${cpus[0]?.model.trim() ?? '-'} ×${cpus.length}`,
        `Load    : ${load}`,
        `RAM     : ${formatBytes(total - free)} / ${formatBytes(total)}`,
        `Proses  : ${formatBytes(mem.rss)} RSS • ${formatBytes(mem.heapUsed)} heap`,
        `Node    : ${process.version}`,
        `Uptime  : ${formatDuration(os.uptime() * 1000)}`
      ])
    )
  }
}

const self: Command = {
  name: 'self',
  description: 'Ubah mode bot: self (hanya owner) / public',
  usage: 'self [on|off]',
  owner: true,
  async run({ rt, m, args }) {
    const arg = args[0]?.toLowerCase()
    const next =
      arg === 'on' || arg === 'self'
        ? 'self'
        : arg === 'off' || arg === 'public'
          ? 'public'
          : rt.mode === 'self'
            ? 'public'
            : 'self'
    rt.mode = next
    await m.reply(
      next === 'self'
        ? '🔒 Mode *self* aktif — hanya owner yang bisa memakai bot.'
        : '🔓 Mode *public* aktif — semua orang bisa memakai bot.'
    )
  }
}

const ROW_LIMIT = 10
const clip = (s: string, n: number) => (s.length <= n ? s : `${s.slice(0, n - 1)}…`)

const menuList: Command = {
  name: 'menulist',
  description: 'Daftar command sebagai option list interaktif',
  usage: 'menulist [kategori]',
  async run({ rt, m, prefix, args }) {
    const { config } = rt
    const categories = rt.registry.categories()
    const names = [...categories.keys()]
    const filter = (args[0] ?? '').toLowerCase()
    const category = names.find((c) => c.toLowerCase() === filter)

    if (filter && !category) {
      return void (await m.reply(`Kategori "${filter}" tidak ada.\nKategori: ${names.join(', ')}`))
    }

    let sections: { title: string; rows: { id: string; title: string; description?: string }[] }[]
    if (!category) {
      sections = [
        {
          title: 'Kategori',
          rows: names.slice(0, ROW_LIMIT).map((c) => ({
            id: `${prefix}menulist ${c}`,
            title: clip(`${prefix}menulist ${c}`, 24),
            description: `${categories.get(c)!.length} command`
          }))
        }
      ]
    } else {
      const entries = categories.get(category)!
      const rows = entries.slice(0, ROW_LIMIT).map((e) => ({
        id: `${prefix}${e.command.name}`,
        title: clip(`${prefix}${e.command.name}${e.command.owner ? ' 👑' : ''}`, 24),
        description: clip(e.command.description, 72)
      }))
      if (entries.length > ROW_LIMIT) {
        rows.push({
          id: `${prefix}menu ${category}`,
          title: 'Lihat teks lengkap',
          description: `${entries.length - ROW_LIMIT} command lainnya ada di ${prefix}menu ${category}`
        })
      }
      sections = [{ title: clip(category, 24), rows }]
    }

    await m.send({
      interactive: {
        header: { title: clip(config.bot.name, 60) },
        body: `${greeting(config.timezone)}, ${m.pushName || 'kak'}!\nPilih opsi di bawah ini.`,
        footer: `${capitalize(rt.mode)} • Prefix ${config.prefixes.join(' ')}`,
        nativeFlow: {
          buttons: [
            {
              type: 'single_select',
              title: category ? 'Pilih command' : 'Pilih kategori',
              sections
            }
          ]
        }
      }
    })
  }
}

const help: Command = {
  name: 'help',
  description: 'Bantuan & detail sebuah command',
  usage: 'help [command]',
  async run({ rt, m, prefix, args }) {
    const name = args[0]?.replace(new RegExp(`^${prefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`), '')
    if (!name) {
      return void (await m.reply(
        [
          `*Bantuan ${rt.config.bot.name}*`,
          `• ${prefix}menu — daftar semua command`,
          `• ${prefix}help <command> — detail command`,
          `• ${prefix}info — tentang bot`
        ].join('\n')
      ))
    }
    const entry = rt.registry.find(name)
    if (!entry) return void (await m.reply(`Command "${name}" tidak ditemukan.`))
    const c = entry.command
    const flags = [c.owner && 'owner', c.group && 'grup', c.private && 'pribadi', c.admin && 'admin', c.botAdmin && 'bot admin']
      .filter(Boolean)
      .join(', ')
    await m.reply(
      box(`${prefix}${c.name}`, [
        `Kategori : ${entry.category}`,
        `Deskripsi: ${c.description}`,
        `Pemakaian: ${prefix}${c.usage ?? c.name}`,
        `Alias    : ${c.aliases?.length ? c.aliases.map((a) => prefix + a).join(', ') : '-'}`,
        `Syarat   : ${flags || '-'}`,
        ...(c.details?.length ? ['', ...c.details] : [])
      ])
    )
  }
}

const info: Command = {
  name: 'info',
  aliases: ['about'],
  description: 'Informasi tentang bot',
  async run({ rt, m }) {
    const { config } = rt
    const pkg = readPackageInfo()
    await m.reply(
      box('Info', [
        `Nama    : ${config.bot.name}`,
        `Versi   : ${pkg.version}`,
        `Library : Baileys ${pkg.baileys}`,
        `Runtime : Node ${process.version}`,
        `Tipe    : Multi-device • Plugin ESM • SQLite`,
        `Owner   : ${config.owners.map((o) => o.name).join(', ')}`
      ])
    )
  }
}

export default definePlugin({ commands: [menu, menuList, ping, status, server, self, help, info] })
