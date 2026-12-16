/**
 * Name : IP Whois / Lookup
 * Usage : .ipwhois <ip>
 * Alias : .iplookup
 * API : https://ipwho.is/<ip> (gratis 10.000 permintaan/bulan per IP server;
 *       key opsional lewat environment IPWHOIS_API_KEY)
 */

import { isIP } from 'node:net'
import { definePlugin, type Command } from '../core/plugin.js'

const API_BASE = 'https://ipwho.is'
const API_TIMEOUT_MS = 15_000
const API_KEY = process.env.IPWHOIS_API_KEY?.trim() || ''

export interface IpInfo {
  ip?: string
  success?: boolean
  message?: string
  type?: string
  continent?: string
  continent_code?: string
  country?: string
  country_code?: string
  region?: string
  region_code?: string
  city?: string
  latitude?: number
  longitude?: number
  is_eu?: boolean
  postal?: string | number
  calling_code?: string
  capital?: string
  borders?: string
  flag?: { img?: string; emoji?: string; emoji_unicode?: string }
  connection?: { asn?: number; org?: string; isp?: string; domain?: string }
  timezone?: { id?: string; abbr?: string; is_dst?: boolean; offset?: number; utc?: string }
}

/** Ambil info IP publik dari ipwho.is; melempar error dengan pesan yang bisa dibaca user. */
export async function lookupIp(ip: string, fetchFn: typeof fetch = fetch, key = API_KEY): Promise<IpInfo> {
  const url = `${API_BASE}/${encodeURIComponent(ip)}${key ? `?key=${encodeURIComponent(key)}` : ''}`
  let res: Response
  try {
    res = await fetchFn(url, { signal: AbortSignal.timeout(API_TIMEOUT_MS), headers: { accept: 'application/json' } })
  } catch (err) {
    const name = (err as Error)?.name
    throw new Error(name === 'TimeoutError' || name === 'AbortError' ? 'API ipwho.is tidak merespons (timeout).' : 'Tidak bisa terhubung ke API ipwho.is.')
  }

  const data = (await res.json().catch(() => null)) as IpInfo | null
  if (!data) throw new Error(`Respons API tidak valid (HTTP ${res.status}).`)
  if (data.success === false) {
    const message = data.message ?? `HTTP ${res.status}`
    if (/reserved range/i.test(message)) throw new Error(`IP ${ip} berada di rentang privat/reserved, bukan IP publik.`)
    if (/invalid ip/i.test(message)) throw new Error(`Bukan alamat IP yang valid: ${ip}`)
    throw new Error(message)
  }
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  return data
}

/** Waktu setempat di zona waktu IP, dihitung sendiri (API tidak mengirim current_time). */
export function localTime(timezone?: IpInfo['timezone'], now: Date = new Date()): string {
  const tz = timezone?.id
  try {
    if (tz) {
      return new Intl.DateTimeFormat('id-ID', { timeZone: tz, dateStyle: 'full', timeStyle: 'medium' }).format(now)
    }
  } catch {
    // zona tidak dikenal → pakai offset
  }
  const offset = timezone?.offset
  if (typeof offset === 'number') {
    const shifted = new Date(now.getTime() + offset * 1000)
    return `${new Intl.DateTimeFormat('id-ID', { timeZone: 'UTC', dateStyle: 'full', timeStyle: 'medium' }).format(shifted)} (UTC${timezone?.utc ?? ''})`
  }
  return '-'
}

const coord = (n?: number): string => (typeof n === 'number' ? n.toFixed(4) : '-')
const dash = (v?: string | number | null): string => (v === undefined || v === null || v === '' ? '-' : String(v))

export function formatIpInfo(data: IpInfo, now: Date = new Date()): string {
  const flag = data.flag?.emoji ? ` ${data.flag.emoji}` : ''
  const cc = data.country_code ? ` (${data.country_code})` : ''
  const asn = data.connection?.asn ? `AS${data.connection.asn}` : '-'
  const map = data.latitude !== undefined && data.longitude !== undefined ? `https://maps.google.com/?q=${data.latitude},${data.longitude}` : ''
  const eu = data.is_eu ? ' 🇪🇺' : ''
  const utc = data.timezone?.utc ? ` • UTC${data.timezone.utc}` : ''

  return [
    `🌍 *IP WHOIS*${flag}`,
    `> ${dash(data.ip)} • ${dash(data.type)}`,
    '',
    '╭─「 *LOKASI* 」',
    `│ ◦ Negara   : ${dash(data.country)}${cc}${eu}`,
    `│ ◦ Wilayah  : ${dash(data.region)}${data.region_code ? ` (${data.region_code})` : ''}`,
    `│ ◦ Kota     : ${dash(data.city)}${data.postal ? ` ${data.postal}` : ''}`,
    `│ ◦ Benua    : ${dash(data.continent)}${data.continent_code ? ` (${data.continent_code})` : ''}`,
    `│ ◦ Koordinat: ${coord(data.latitude)}, ${coord(data.longitude)}`,
    ...(map ? [`│ ◦ Peta     : ${map}`] : []),
    '╰───────────────',
    '╭─「 *JARINGAN* 」',
    `│ ◦ ASN      : ${asn}`,
    `│ ◦ ISP      : ${dash(data.connection?.isp)}`,
    `│ ◦ Org      : ${dash(data.connection?.org)}`,
    `│ ◦ Domain   : ${dash(data.connection?.domain)}`,
    '╰───────────────',
    '╭─「 *WAKTU & LAINNYA* 」',
    `│ ◦ Zona     : ${dash(data.timezone?.id)}${utc}`,
    `│ ◦ Sekarang : ${localTime(data.timezone, now)}`,
    `│ ◦ Ibukota  : ${dash(data.capital)}${data.calling_code ? ` • +${data.calling_code}` : ''}`,
    ...(data.borders ? [`│ ◦ Batas    : ${data.borders.split(',').join(', ')}`] : []),
    '╰───────────────',
    '_via ipwho.is_'
  ].join('\n')
}

const ipwhois: Command = {
  name: 'ipwhois',
  aliases: ['iplookup'],
  description: 'Info IP publik: negara, kota, ISP/ASN, zona waktu (ipwho.is)',
  usage: 'ipwhois <ip>',
  cooldown: 5_000,
  details: [
    'Menerima IPv4 dan IPv6 publik, mis. 8.8.4.4 atau 2606:4700::6810:85e5.',
    'Menampilkan lokasi perkiraan, koordinat + link peta, ASN/ISP/organisasi/domain, dan waktu setempat zona IP tersebut.',
    'Sumber: API ipwho.is (gratis 10.000 permintaan/bulan per IP server). Environment IPWHOIS_API_KEY bila punya key berbayar.',
    'IP privat/reserved (192.168.x, 10.x, ::1, …) tidak punya info publik dan akan ditolak.'
  ],
  async run({ m, text, prefix, command }) {
    const ip = text.trim().split(/\s+/)[0] ?? ''
    if (!ip) {
      return void (await m.reply(
        `🌍 *IP LOOKUP*\n\n` +
          `Pakai: \`${prefix}${command} <ip>\`\n` +
          `Contoh: \`${prefix}${command} 8.8.4.4\` • \`${prefix}${command} 2606:4700::6810:85e5\``
      ))
    }
    if (isIP(ip) === 0) {
      return void (await m.reply(`⚠️ Bukan alamat IP yang valid: ${ip}\nKirim IPv4 atau IPv6 publik, mis. 8.8.4.4`))
    }

    await m.react('⏳').catch(() => undefined)
    try {
      const data = await lookupIp(ip)
      await m.react('✅').catch(() => undefined)
      await m.reply(formatIpInfo(data))
    } catch (err) {
      await m.react('❌').catch(() => undefined)
      await m.reply(`❌ Gagal lookup IP: ${(err as Error)?.message ?? String(err)}`)
    }
  }
}

export default definePlugin({ commands: [ipwhois] })

/** Diekspor untuk pengujian lokal (bukan bagian dari API plugin). */
export const __test = { lookupIp, formatIpInfo, localTime, API_BASE }
