import os from 'node:os'
import { definePlugin, type Command } from '../core/plugin.js'
import { capitalize, formatBytes, formatDuration, greeting, readPackageInfo } from '../core/utils.js'

const box = (title: string, lines: string[]) =>
  [`╭─〔 *${title}* 〕`, ...lines.map((l) => `│ ${l}`), '╰────────────'].join('\n')

const menu: Command = {
  name: 'menu',
  description: 'Tampilkan daftar command',
  usage: 'menu [kategori]',
  async run({ rt, m, prefix, text }) {
    const { config } = rt
    const categories = rt.registry.categories()
    const filter = text.trim().toLowerCase()

    const header = box(config.bot.name, [
      `${greeting(config.timezone)}, ${m.pushName || 'kak'}!`,
      `Mode   : ${capitalize(rt.mode)}`,
      `Prefix : ${config.prefixes.join('  ')}`,
      `Uptime : ${formatDuration(rt.uptime)}`
    ])

    const blocks: string[] = []
    for (const [category, entries] of categories) {
      if (filter && category.toLowerCase() !== filter) continue
      blocks.push(
        box(
          category,
          entries.map((e) => `• ${prefix}${e.command.name}${e.command.owner ? ' 👑' : ''}`)
        )
      )
    }

    if (blocks.length === 0) {
      const names = [...categories.keys()].join(', ')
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
        `Syarat   : ${flags || '-'}`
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

export default definePlugin({ commands: [menu, ping, status, server, self, help, info] })
