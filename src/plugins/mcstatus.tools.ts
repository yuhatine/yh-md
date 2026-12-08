/**
 * Minecraft Server Status
 *
 * Cek status server Minecraft lewat https://teramont.net/api/mcstatus
 * (server=<address>&type=<java|bedrock>).
 */

import { definePlugin, type Command } from '../core/plugin.js'

const API_BASE = 'https://teramont.net/api/mcstatus'
const API_TIMEOUT_MS = 20_000

type McType = 'java' | 'bedrock'

interface McStatusResponse {
  online?: boolean
  host?: string
  port?: number
  ip_address?: string | null
  eula_blocked?: boolean
  version?: { name?: string; name_clean?: string; protocol?: number }
  players?: { online?: number; max?: number }
  motd?: { raw?: string; clean?: string }
  gamemode?: string
  edition?: string
  software?: string | null
  plugins?: string[]
  error?: string
}

const fmtNum = (n?: number): string => (typeof n === 'number' ? n.toLocaleString('id-ID') : '-')

/** Bersihkan MOTD: buang kode § dan rapikan baris baru. */
function cleanMotd(text?: string): string {
  const s = String(text ?? '')
    .replace(/§./g, '')
    .replace(/\s*\n\s*/g, ' • ')
    .trim()
  return s || '-'
}

function formatStatus(data: McStatusResponse, type: McType): string {
  const host = data.host ?? '-'
  const port = data.port ? `:${data.port}` : ''
  const lines: string[] = [
    `⛏️ *MINECRAFT STATUS*`,
    `> ${host}${port} • ${type === 'bedrock' ? 'Bedrock' : 'Java'}`,
    '',
    '╭─「 *SERVER* 」'
  ]

  if (!data.online) {
    lines.push(`│ ◦ Status : 🔴 Offline / tidak terjangkau`)
    lines.push('╰───────────────')
    return lines.join('\n')
  }

  const version = data.version?.name_clean ?? data.version?.name ?? '-'
  lines.push(`│ ◦ Status : 🟢 Online`)
  lines.push(`│ ◦ Versi  : ${version}`)
  lines.push(`│ ◦ Pemain : ${fmtNum(data.players?.online)} / ${fmtNum(data.players?.max)}`)

  if (data.edition) lines.push(`│ ◦ Edisi  : ${data.edition}`)
  if (data.gamemode) lines.push(`│ ◦ Mode   : ${data.gamemode}`)
  if (data.software) lines.push(`│ ◦ Software : ${data.software}`)
  if (data.plugins?.length) lines.push(`│ ◦ Plugin : ${data.plugins.length}`)

  lines.push(`│ ◦ MOTD   : ${cleanMotd(data.motd?.clean ?? data.motd?.raw)}`)
  lines.push('╰───────────────')

  if (data.eula_blocked) lines.push('', '⚠️ Server menandai EULA belum diterima.')
  return lines.join('\n')
}

async function fetchStatus(address: string, type: McType): Promise<McStatusResponse> {
  const url = `${API_BASE}?server=${encodeURIComponent(address)}&type=${type}`
  const res = await fetch(url, {
    signal: AbortSignal.timeout(API_TIMEOUT_MS),
    headers: { accept: 'application/json' }
  })
  const text = await res.text()

  let data: McStatusResponse
  try {
    data = JSON.parse(text) as McStatusResponse
  } catch {
    throw new Error(`Respons API tidak valid (HTTP ${res.status}).`)
  }

  if (data.error) throw new Error(data.error)
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  return data
}

const mcstatus: Command = {
  name: 'mcstatus',
  aliases: ['mcstat', 'mcsrv'],
  description: 'Cek status server Minecraft (Java/Bedrock)',
  usage: 'mcstatus <address> [java|bedrock]',
  async run({ m, text, prefix, command }) {
    const [address, rawType = 'java'] = text.trim().split(/\s+/)
    const type = rawType.toLowerCase() as McType

    if (!address) {
      return void (await m.reply(
        `⛏️ *MC STATUS*\n\n` +
          `*Pakai:* \`${prefix}${command} <address> [java|bedrock]\`\n\n` +
          `*Contoh:*\n` +
          `• \`${prefix}${command} donutsmp.net java\`\n` +
          `• \`${prefix}${command} play.cubecraft.net bedrock\``
      ))
    }

    if (type !== 'java' && type !== 'bedrock') {
      return void (await m.reply(`⚠️ Tipe server harus \`java\` atau \`bedrock\`.`))
    }

    await m.react('⏳').catch(() => undefined)
    try {
      const data = await fetchStatus(address, type)
      await m.react('✅').catch(() => undefined)
      await m.reply(formatStatus(data, type))
    } catch (err) {
      await m.react('❌').catch(() => undefined)
      await m.reply(`❌ Gagal cek status: ${(err as Error)?.message ?? String(err)}`)
    }
  }
}

export default definePlugin({ commands: [mcstatus] })

/** Diekspor untuk pengujian lokal (bukan bagian dari API plugin). */
export const __test = { formatStatus, fetchStatus, cleanMotd }
