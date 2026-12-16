export type PairingType = 'qr' | 'code'
export type BotMode = 'public' | 'self'
export type LogLevel = 'silent' | 'fatal' | 'error' | 'warn' | 'info' | 'debug' | 'trace'
export type BrowserPlatform = 'ubuntu' | 'macOS' | 'windows' | 'baileys'
export type WAVersionTuple = [number, number, number]

export interface Owner {
  name: string
  number: string
}

export interface Messages {
  ownerOnly: string
  groupOnly: string
  privateOnly: string
  adminOnly: string
  botAdminOnly: string
  /** gunakan {s} untuk sisa detik */
  cooldown: string
  /** gunakan {limit} dan {s} */
  limit: string
  error: string
  /** dikirim ke user yang dibanned saat mencoba memakai command */
  banned: string
}

export interface YhmdConfigInput {
  bot: { name: string; number: string }
  pairing: { type: PairingType; customCode?: string }
  owners: Owner[]
  prefixes?: string[]
  mode?: BotMode
  cooldownMs?: number
  timezone?: string
  autoRead?: boolean
  alwaysOnline?: boolean
  notifyOwnerOnStart?: boolean
  /** Pesan welcome saat anggota masuk grup (default true) */
  welcome?: boolean
  /** Pesan goodbye saat anggota keluar grup (default true) */
  goodbye?: boolean
  hotReload?: boolean
  browser?: { platform?: BrowserPlatform; name?: string }
  waVersion?: WAVersionTuple | null
  logLevel?: LogLevel
  baileysLogLevel?: LogLevel
  paths?: { database?: string; auth?: string }
  messages?: Partial<Messages>
  /** Kunci API eksternal. jakyKey untuk plugin .surah (JAKY_API_KEY di .env) */
  api?: { jakyKey?: string }
}

export interface YhmdConfig {
  bot: { name: string; number: string }
  pairing: { type: PairingType; customCode?: string }
  owners: Owner[]
  prefixes: string[]
  mode: BotMode
  cooldownMs: number
  timezone: string
  autoRead: boolean
  alwaysOnline: boolean
  notifyOwnerOnStart: boolean
  welcome: boolean
  goodbye: boolean
  hotReload: boolean
  browser: { platform: BrowserPlatform; name: string }
  waVersion: WAVersionTuple | null
  logLevel: LogLevel
  baileysLogLevel: LogLevel
  paths: { database: string; auth: string }
  messages: Messages
  api: { jakyKey: string }
}

/** Helper agar config mendapat autocomplete & type-check. */
export function defineConfig(config: YhmdConfigInput): YhmdConfigInput {
  return config
}

/** "0812-345" → "62812345", "+62 812" → "62812" */
export function normalizeNumber(input: string): string {
  let n = String(input ?? '').replace(/\D/g, '')
  if (n.startsWith('0')) n = '62' + n.slice(1)
  return n
}

const DEFAULT_MESSAGES: Messages = {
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

export function resolveConfig(input: YhmdConfigInput): YhmdConfig {
  const botNumber = normalizeNumber(input.bot.number)
  const owners = (input.owners ?? [])
    .map((o) => ({ name: o.name, number: normalizeNumber(o.number) }))
    .filter((o) => o.number.length >= 8)

  if (input.pairing.type !== 'qr' && input.pairing.type !== 'code') {
    throw new Error(`[yhmd.config] pairing.type harus 'qr' atau 'code'`)
  }
  if (input.pairing.type === 'code' && botNumber.length < 8) {
    throw new Error('[yhmd.config] pairing.type = "code" membutuhkan bot.number yang valid')
  }
  if (input.pairing.customCode && !/^[A-Z0-9]{8}$/.test(input.pairing.customCode)) {
    throw new Error('[yhmd.config] pairing.customCode harus tepat 8 karakter A-Z/0-9')
  }
  if (owners.length === 0) {
    throw new Error('[yhmd.config] minimal isi satu owner di owners[]')
  }

  const prefixes = (input.prefixes ?? ['.']).filter(Boolean)

  return {
    bot: { name: input.bot.name || 'Yh-MD', number: botNumber },
    pairing: { type: input.pairing.type, customCode: input.pairing.customCode },
    owners,
    prefixes: prefixes.length ? prefixes : ['.'],
    mode: input.mode ?? 'public',
    cooldownMs: input.cooldownMs ?? 3000,
    timezone: input.timezone ?? 'Asia/Jakarta',
    autoRead: input.autoRead ?? false,
    alwaysOnline: input.alwaysOnline ?? false,
    notifyOwnerOnStart: input.notifyOwnerOnStart ?? true,
    welcome: input.welcome ?? true,
    goodbye: input.goodbye ?? true,
    hotReload: input.hotReload ?? true,
    browser: {
      platform: input.browser?.platform ?? 'ubuntu',
      name: input.browser?.name ?? 'Chrome'
    },
    waVersion: input.waVersion ?? null,
    logLevel: input.logLevel ?? 'info',
    baileysLogLevel: input.baileysLogLevel ?? 'silent',
    paths: {
      database: input.paths?.database ?? 'data/yhmd.db',
      auth: input.paths?.auth ?? 'data/auth.db'
    },
    messages: { ...DEFAULT_MESSAGES, ...input.messages },
    api: { jakyKey: input.api?.jakyKey?.trim() ?? '' }
  }
}
