import { readFileSync } from 'node:fs'
import { join } from 'node:path'

export const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

export function capitalize(s: string): string {
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : s
}

export function formatDuration(ms: number): string {
  const s = Math.floor(ms / 1000)
  const d = Math.floor(s / 86400)
  const h = Math.floor((s % 86400) / 3600)
  const m = Math.floor((s % 3600) / 60)
  const sec = s % 60
  return [d && `${d}h`, h && `${h}j`, m && `${m}m`, `${sec}d`].filter(Boolean).join(' ')
}

export function formatBytes(bytes: number): string {
  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  let i = 0
  let n = bytes
  while (n >= 1024 && i < units.length - 1) {
    n /= 1024
    i++
  }
  return `${n.toFixed(i === 0 ? 0 : 2)} ${units[i]}`
}

export function greeting(timezone: string): string {
  const hour = Number(
    new Intl.DateTimeFormat('en-GB', { hour: 'numeric', hour12: false, timeZone: timezone }).format(new Date())
  )
  if (hour < 4) return 'Selamat dini hari'
  if (hour < 11) return 'Selamat pagi'
  if (hour < 15) return 'Selamat siang'
  if (hour < 19) return 'Selamat sore'
  return 'Selamat malam'
}

/** Ambil angka dari JID: "6281@s.whatsapp.net" → "6281" */
export function jidToNumber(jid: string | null | undefined): string {
  return (jid ?? '').split('@')[0]!.split(':')[0]!
}

function readJson(path: string): Record<string, unknown> | null {
  try {
    return JSON.parse(readFileSync(path, 'utf8')) as Record<string, unknown>
  } catch {
    return null
  }
}

export function readPackageInfo(): { name: string; version: string; baileys: string } {
  const root = process.cwd()
  const pkg = readJson(join(root, 'package.json'))
  const bail = readJson(join(root, 'node_modules', 'baileys', 'package.json'))
  return {
    name: String(pkg?.name ?? 'yh-md'),
    version: String(pkg?.version ?? '0.0.0'),
    baileys: String(bail?.version ?? 'unknown')
  }
}
