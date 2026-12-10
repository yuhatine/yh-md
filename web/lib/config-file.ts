import fs from 'node:fs/promises'
import path from 'node:path'
import vm from 'node:vm'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { PROJECT_ROOT } from './paths'
import type { BotConfigValues } from './types'

const exec = promisify(execFile)

/** File konfigurasi utama bot. */
export const CONFIG_FILE = path.join(PROJECT_ROOT, 'yhmd.config.ts')

export const LOG_LEVELS = ['silent', 'fatal', 'error', 'warn', 'info', 'debug', 'trace'] as const
export const BROWSER_PLATFORMS = ['ubuntu', 'macOS', 'windows', 'baileys'] as const

export const MESSAGE_KEYS = [
  'ownerOnly',
  'groupOnly',
  'privateOnly',
  'adminOnly',
  'botAdminOnly',
  'cooldown',
  'limit',
  'error',
  'banned'
] as const

const DEFAULT_MESSAGES: Record<string, string> = {
  ownerOnly: '⚠️ Command ini khusus owner.',
  groupOnly: '⚠️ Command ini hanya bisa dipakai di grup.',
  privateOnly: '⚠️ Command ini hanya bisa dipakai di chat pribadi.',
  adminOnly: '⚠️ Command ini khusus admin grup.',
  botAdminOnly: '⚠️ Jadikan bot sebagai admin grup dulu.',
  cooldown: '⏳ Tunggu {s} detik lagi sebelum memakai command ini.',
  limit: '⏳ Kuota command habis ({limit} per 10 menit). Coba lagi dalam {s} detik.',
  error: '❌ Terjadi kesalahan saat menjalankan command.',
  banned: '🚫 Kamu dibanned dari bot ini.'
}

/** Nilai default yang sama dengan resolveConfig() di bot. */
export const DEFAULT_CONFIG_VALUES: BotConfigValues = {
  bot: { name: 'Yh-MD', number: '' },
  pairing: { type: 'qr', customCode: '' },
  owners: [],
  prefixes: ['.'],
  mode: 'public',
  cooldownMs: 3000,
  timezone: 'Asia/Jakarta',
  autoRead: false,
  alwaysOnline: false,
  notifyOwnerOnStart: true,
  welcome: true,
  goodbye: true,
  hotReload: true,
  browser: { platform: 'ubuntu', name: 'Chrome' },
  waVersion: '',
  logLevel: 'info',
  baileysLogLevel: 'silent',
  paths: { database: 'data/yhmd.db', auth: 'data/auth.db' },
  messages: { ...DEFAULT_MESSAGES }
}

function asText(v: unknown, fallback: string): string {
  return typeof v === 'string' ? v : fallback
}

function asBool(v: unknown, fallback: boolean): boolean {
  return typeof v === 'boolean' ? v : fallback
}

function asNum(v: unknown, fallback: number): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback
}

function oneOf<T extends string>(v: unknown, allowed: readonly T[], fallback: T): T {
  return typeof v === 'string' && (allowed as readonly string[]).includes(v) ? (v as T) : fallback
}

/** Rapikan objek mentah (hasil parse file atau input form) menjadi BotConfigValues lengkap. */
export function normalizeConfig(raw: unknown): BotConfigValues {
  const o = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const rec = (v: unknown): Record<string, unknown> =>
    v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {}

  const bot = rec(o.bot)
  const pairing = rec(o.pairing)
  const browser = rec(o.browser)
  const paths = rec(o.paths)
  const messages = rec(o.messages)

  const owners = Array.isArray(o.owners)
    ? o.owners
        .filter((x): x is Record<string, unknown> => Boolean(x) && typeof x === 'object')
        .map((x) => ({ name: asText(x.name, ''), number: asText(x.number, '') }))
    : []

  const prefixes = Array.isArray(o.prefixes)
    ? o.prefixes.filter((p): p is string => typeof p === 'string' && p.length > 0)
    : []

  const waVersion = Array.isArray(o.waVersion)
    ? o.waVersion.filter((n) => typeof n === 'number').join('.')
    : ''

  return {
    bot: { name: asText(bot.name, DEFAULT_CONFIG_VALUES.bot.name), number: asText(bot.number, '') },
    pairing: {
      type: pairing.type === 'code' ? 'code' : 'qr',
      customCode: asText(pairing.customCode, '')
    },
    owners,
    prefixes: prefixes.length ? prefixes : ['.'],
    mode: o.mode === 'self' ? 'self' : 'public',
    cooldownMs: asNum(o.cooldownMs, DEFAULT_CONFIG_VALUES.cooldownMs),
    timezone: asText(o.timezone, DEFAULT_CONFIG_VALUES.timezone),
    autoRead: asBool(o.autoRead, false),
    alwaysOnline: asBool(o.alwaysOnline, false),
    notifyOwnerOnStart: asBool(o.notifyOwnerOnStart, true),
    welcome: asBool(o.welcome, true),
    goodbye: asBool(o.goodbye, true),
    hotReload: asBool(o.hotReload, true),
    browser: {
      platform: oneOf(browser.platform, BROWSER_PLATFORMS, 'ubuntu'),
      name: asText(browser.name, 'Chrome')
    },
    waVersion,
    logLevel: oneOf(o.logLevel, LOG_LEVELS, 'info'),
    baileysLogLevel: oneOf(o.baileysLogLevel, LOG_LEVELS, 'silent'),
    paths: {
      database: asText(paths.database, DEFAULT_CONFIG_VALUES.paths.database),
      auth: asText(paths.auth, DEFAULT_CONFIG_VALUES.paths.auth)
    },
    messages: Object.fromEntries(
      MESSAGE_KEYS.map((k) => [k, asText(messages[k], DEFAULT_MESSAGES[k] ?? '')])
    )
  }
}

/** Ambil teks objek `{ ... }` pertama setelah defineConfig(...), sadar string & komentar. */
function extractObjectText(content: string): string | null {
  const at = content.indexOf('defineConfig')
  if (at < 0) return null
  const start = content.indexOf('{', at)
  if (start < 0) return null

  let depth = 0
  let quote: string | null = null
  let escape = false
  let lineComment = false
  let blockComment = false

  for (let i = start; i < content.length; i++) {
    const c = content[i]
    const n = content[i + 1]
    if (lineComment) {
      if (c === '\n') lineComment = false
      continue
    }
    if (blockComment) {
      if (c === '*' && n === '/') {
        blockComment = false
        i++
      }
      continue
    }
    if (quote) {
      if (escape) escape = false
      else if (c === '\\') escape = true
      else if (c === quote) quote = null
      continue
    }
    if (c === '/' && n === '/') {
      lineComment = true
      i++
    } else if (c === '/' && n === '*') {
      blockComment = true
      i++
    } else if (c === "'" || c === '"' || c === '`') {
      quote = c
    } else if (c === '{') {
      depth++
    } else if (c === '}') {
      depth--
      if (depth === 0) return content.slice(start, i + 1)
    }
  }
  return null
}

/** Baca isi yhmd.config.ts. */
export async function readBotConfig(): Promise<string> {
  return fs.readFile(CONFIG_FILE, 'utf8')
}

/**
 * Parse yhmd.config.ts menjadi nilai form.
 * File dievaluasi sebagai objek literal di sandbox vm (tanpa akses fs/proses).
 */
export function parseConfigValues(content: string): { values: BotConfigValues; error: string | null } {
  const objectText = extractObjectText(content)
  if (!objectText) {
    return {
      values: DEFAULT_CONFIG_VALUES,
      error: 'Tidak menemukan defineConfig({ ... }) di yhmd.config.ts.'
    }
  }
  try {
    const raw: unknown = vm.runInNewContext(`(${objectText})`, Object.create(null), { timeout: 1000 })
    return { values: normalizeConfig(raw), error: null }
  } catch (err) {
    return {
      values: DEFAULT_CONFIG_VALUES,
      error: `Config tidak bisa dibaca otomatis (${(err as Error).message}). Edit lewat menu Files.`
    }
  }
}

/** Baca + parse config dari disk. */
export async function readConfigValues(): Promise<{ values: BotConfigValues; error: string | null }> {
  return parseConfigValues(await readBotConfig())
}

function q(s: string): string {
  return `'${s.replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/\n/g, '\\n')}'`
}

/** Render file yhmd.config.ts lengkap dari nilai form. */
export function renderConfigValues(input: BotConfigValues): string {
  const v = normalizeConfig(input)
  const owners = v.owners.length
    ? `[\n${v.owners.map((o) => `    { name: ${q(o.name)}, number: ${q(o.number)} }`).join(',\n')}\n  ]`
    : '[]'
  const prefixes = `[${v.prefixes.map(q).join(', ')}]`
  const waVersion = v.waVersion.trim()
    ? `[${v.waVersion.split('.').map((n) => Number(n.trim())).join(', ')}]`
    : 'null'
  const customCode = v.pairing.type === 'code' && v.pairing.customCode.trim() ? q(v.pairing.customCode.trim()) : 'undefined'
  const messages = MESSAGE_KEYS.map((k) => `    ${k}: ${q(v.messages[k] ?? '')}`).join(',\n')

  return `import { defineConfig } from './src/core/define-config.js'

/**
 * Yh-MD — konfigurasi utama.
 * Dikelola dari panel web (Advanced Settings) atau diedit manual di sini.
 * Nomor ditulis format internasional tanpa "+" (contoh: 6281234567890).
 */
export default defineConfig({
  bot: {
    name: ${q(v.bot.name)},
    /** Nomor WhatsApp yang dijadikan bot (dipakai untuk pairing code) */
    number: ${q(v.bot.number)}
  },

  pairing: {
    /** 'qr'   → scan QR di terminal
     *  'code' → pairing code via nomor bot (bot.number) */
    type: ${q(v.pairing.type)},
    /** Opsional: pairing code custom, tepat 8 karakter A-Z / 0-9 */
    customCode: ${customCode}
  },

  /** Daftar owner. Pesan dari akun bot sendiri (fromMe) selalu dianggap owner. */
  owners: ${owners},

  /** Prefix command. Boleh lebih dari satu, mis. ['.', '!', '/'] */
  prefixes: ${prefixes},

  /** 'public' → semua orang bisa pakai | 'self' → hanya owner.
   *  Bisa diubah saat runtime lewat command .self (tersimpan di SQLite). */
  mode: ${q(v.mode)},

  /** Cooldown default per user per command (ms). Owner tidak kena cooldown. */
  cooldownMs: ${v.cooldownMs},
  timezone: ${q(v.timezone)},

  autoRead: ${v.autoRead},
  alwaysOnline: ${v.alwaysOnline},
  notifyOwnerOnStart: ${v.notifyOwnerOnStart},

  /** Pesan otomatis saat anggota masuk/keluar grup. false = matikan. */
  welcome: ${v.welcome},
  goodbye: ${v.goodbye},

  /** Reload plugin otomatis saat file di src/plugins berubah */
  hotReload: ${v.hotReload},

  /** Browser yang tampil di Perangkat Tertaut */
  browser: { platform: ${q(v.browser.platform)}, name: ${q(v.browser.name)} },

  /** null = ambil versi WA Web terbaru otomatis. Contoh manual: [2, 3000, 1027934701] */
  waVersion: ${waVersion},

  logLevel: ${q(v.logLevel)},
  /** Log internal Baileys. 'silent' disarankan kecuali debugging */
  baileysLogLevel: ${q(v.baileysLogLevel)},

  paths: {
    database: ${q(v.paths.database)},
    auth: ${q(v.paths.auth)}
  },

  messages: {
${messages}
  }
})
`
}

/** Validasi nilai yang tidak dicek TypeScript (dijalankan bot saat start). */
export function validateConfigValues(input: BotConfigValues): string | null {
  const v = normalizeConfig(input)
  const digits = (s: string) => s.replace(/\D/g, '')
  if (v.pairing.type === 'code' && digits(v.bot.number).length < 8) {
    return 'Pairing type "code" membutuhkan nomor bot yang valid.'
  }
  if (v.pairing.type === 'code' && v.pairing.customCode && !/^[A-Z0-9]{8}$/.test(v.pairing.customCode)) {
    return 'Pairing custom code harus tepat 8 karakter A-Z / 0-9.'
  }
  if (!v.owners.length) return 'Minimal satu owner wajib diisi.'
  if (v.owners.some((o) => digits(o.number).length < 8)) return 'Setiap owner harus punya nomor valid (min. 8 digit).'
  if (!v.prefixes.length) return 'Minimal satu prefix command.'
  if (!Number.isFinite(v.cooldownMs) || v.cooldownMs < 0) return 'Cooldown harus angka ≥ 0.'
  if (!v.timezone.trim()) return 'Timezone wajib diisi.'
  if (v.waVersion.trim() && !/^\d+\.\d+\.\d+$/.test(v.waVersion.trim())) {
    return 'Versi WA harus 3 angka, contoh: 2.3000.1027934701.'
  }
  if (!v.paths.database.trim() || !v.paths.auth.trim()) return 'Path database dan auth wajib diisi.'
  return null
}

export interface ConfigCheck {
  ok: boolean
  output: string
}

/** Validasi isi config dengan TypeScript (tanpa menulis file). */
export async function checkConfig(content: string): Promise<ConfigCheck> {
  const tmp = path.join(PROJECT_ROOT, `.yhmd.config.check-${process.pid}-${Date.now()}.ts`)
  await fs.writeFile(tmp, content, 'utf8')
  try {
    await exec(path.join(PROJECT_ROOT, 'node_modules', '.bin', 'tsc'), ['--noEmit', '--skipLibCheck', tmp], {
      cwd: PROJECT_ROOT,
      timeout: 60_000,
      maxBuffer: 4 * 1024 * 1024
    })
    return { ok: true, output: 'Config valid (TypeScript check lolos).' }
  } catch (err) {
    const e = err as { stdout?: string; stderr?: string; message?: string }
    return { ok: false, output: (e.stdout || e.stderr || e.message || 'Check gagal').slice(0, 4000) }
  } finally {
    await fs.rm(tmp, { force: true }).catch(() => undefined)
  }
}

/** Simpan config (dengan backup .bak) setelah validasi. */
export async function saveBotConfig(content: string): Promise<ConfigCheck> {
  if (!content.trim()) throw new Error('Config tidak boleh kosong.')
  if (!content.includes('defineConfig')) throw new Error("Config harus memakai defineConfig dari './src/core/define-config.js'.")
  const check = await checkConfig(content)
  if (!check.ok) return check
  const previous = await fs.readFile(CONFIG_FILE, 'utf8').catch(() => '')
  if (previous) await fs.writeFile(`${CONFIG_FILE}.bak`, previous, 'utf8')
  await fs.writeFile(CONFIG_FILE, content, 'utf8')
  return check
}

/** Simpan nilai form ke yhmd.config.ts. */
export async function saveConfigValues(values: BotConfigValues): Promise<ConfigCheck> {
  const invalid = validateConfigValues(values)
  if (invalid) return { ok: false, output: invalid }
  return saveBotConfig(renderConfigValues(values))
}

/** Kembalikan config dari backup terakhir. */
export async function restoreBotConfig(): Promise<void> {
  const bak = `${CONFIG_FILE}.bak`
  const content = await fs.readFile(bak, 'utf8').catch(() => null)
  if (content === null) throw new Error('Backup config tidak ditemukan.')
  await fs.writeFile(CONFIG_FILE, content, 'utf8')
}
