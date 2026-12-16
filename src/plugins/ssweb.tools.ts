/**
 * Name : Screenshot Website
 * Usage : .ssweb <url>                                → layar desktop (default)
 *         .ssweb <url> | <template>                   → desktop | tablet | tablet landscape | handphone | android
 *         .ssweb <url> | <lebar>x<tinggi>             → ukuran layar bebas, mis. 1280x720
 *         .ssweb <url> | <template|ukuran> | full     → seluruh halaman, bukan satu layar
 * Alias : .ssw .captureawebsite
 *
 * Halaman dirender Google Chrome headless lewat playwright-core (Chrome diambil dari
 * sistem, bisa dioverride lewat environment CHROME_PATH). Tanpa API pihak ketiga.
 */

import { lookup } from 'node:dns/promises'
import { isIP } from 'node:net'
import { chromium, devices, type BrowserContextOptions } from 'playwright-core'
import { definePlugin, type Command, type Ctx } from '../core/plugin.js'
import { formatBytes } from '../core/utils.js'

/** Chrome yang dipakai playwright-core (default: Chrome stabil di sistem, channel "chrome"). */
const CHROME_PATH = process.env.CHROME_PATH?.trim() || ''

const NAV_TIMEOUT_MS = 30_000
const IDLE_TIMEOUT_MS = 8_000
const FONT_TIMEOUT_MS = 3_000
const PROCESS_TIMEOUT_MS = 60_000
/** Tinggi halaman penuh dibatasi agar gambar tidak mustahil dibaca / melewati batas Chromium. */
const MAX_FULL_HEIGHT = 10_000
const MAX_DEVICE_PIXELS = 16_000
/** PNG di atas ini diambil ulang sebagai JPEG supaya ringan dikirim. */
const MAX_PNG_BYTES = 4 * 1024 * 1024
const MIN_SIDE = 200
const MAX_WIDTH = 5000
const MAX_HEIGHT = 8000
const MAX_QUEUE = 6

// ---------------------------------------------------------------------------
// Template perangkat
// ---------------------------------------------------------------------------

export interface DeviceTemplate {
  label: string
  icon: string
  width: number
  height: number
  scale: number
  userAgent: string
  mobile: boolean
  hasTouch: boolean
}

const DESKTOP_UA = devices['Desktop Chrome'].userAgent
const iPad = devices['iPad Mini']
const iPhone = devices['iPhone 13']
const pixel = devices['Pixel 5']

export const TEMPLATES: Record<string, DeviceTemplate> = {
  desktop: {
    label: 'Desktop',
    icon: '🖥',
    width: 1920,
    height: 1080,
    scale: 1,
    userAgent: DESKTOP_UA,
    mobile: false,
    hasTouch: false
  },
  tablet: {
    label: 'Tablet (iPad)',
    icon: '📲',
    width: 768,
    height: 1024,
    scale: 2,
    userAgent: iPad.userAgent,
    mobile: true,
    hasTouch: true
  },
  'tablet landscape': {
    label: 'Tablet landscape (iPad)',
    icon: '📲',
    width: 1024,
    height: 768,
    scale: 2,
    userAgent: iPad.userAgent,
    mobile: true,
    hasTouch: true
  },
  handphone: {
    label: 'Handphone (iPhone)',
    icon: '📱',
    width: 390,
    height: 844,
    scale: 3,
    userAgent: iPhone.userAgent,
    mobile: true,
    hasTouch: true
  },
  android: {
    label: 'Android (Pixel)',
    icon: '📱',
    width: 393,
    height: 851,
    scale: pixel.deviceScaleFactor,
    userAgent: pixel.userAgent,
    mobile: true,
    hasTouch: true
  }
}

const ALIASES: Record<string, string> = {
  pc: 'desktop',
  laptop: 'desktop',
  komputer: 'desktop',
  pad: 'tablet',
  ipad: 'tablet',
  tab: 'tablet',
  tabletl: 'tablet landscape',
  'pad landscape': 'tablet landscape',
  'ipad landscape': 'tablet landscape',
  hp: 'handphone',
  phone: 'handphone',
  mobile: 'handphone',
  iphone: 'handphone',
  pixel: 'android',
  'handphone android': 'android',
  'hp android': 'android'
}

const normalizeSpec = (s: string) =>
  s
    .toLowerCase()
    .replace(/[-_.]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()

export const TEMPLATE_LIST = Object.keys(TEMPLATES).join(', ')

/** Ukuran bebas: hanya ukuran layar yang berubah, tanpa emulasi perangkat. */
const CUSTOM_DEVICE: DeviceTemplate = {
  label: 'Desktop (ukuran bebas)',
  icon: '🖥',
  width: 0,
  height: 0,
  scale: 1,
  userAgent: DESKTOP_UA,
  mobile: false,
  hasTouch: false
}

/** Nama template (dengan alias) → kunci TEMPLATES; selain itu null. */
export function resolveTemplate(spec: string): string | null {
  const key = normalizeSpec(spec)
  return TEMPLATES[key] ? key : (ALIASES[key] ?? null)
}

// ---------------------------------------------------------------------------
// Permintaan
// ---------------------------------------------------------------------------

export interface SsRequest {
  url: string
  /** kunci TEMPLATES; undefined bila ukuran bebas */
  template?: string
  width: number
  height: number
  fullPage: boolean
}

const hasScheme = (s: string) => /^[a-z][a-z\d+.-]*:/i.test(s)
const looksLikeHost = (s: string) => /^[^\s/\\]+\.[^\s/\\]+(:\d+)?(\/|$)/.test(s)
export const isUrl = (s: string) => /^https?:\/\/\S+$/i.test(s) || (!hasScheme(s) && looksLikeHost(s))
export const withScheme = (s: string) => (/^https?:\/\//i.test(s) ? s : `https://${s}`)

/** Ukuran bebas "1280x720" → { width, height }; selain itu null. */
export function parseSize(spec: string): { width: number; height: number } | null {
  const m = /^(\d{2,5})\s*[x×*]\s*(\d{2,5})$/.exec(normalizeSpec(spec).replace(/\s+/g, ''))
  if (!m) return null
  const width = Number(m[1])
  const height = Number(m[2])
  if (width < MIN_SIDE || width > MAX_WIDTH || height < MIN_SIDE || height > MAX_HEIGHT) return null
  return { width, height }
}

/**
 * ".ssweb <url> | <template|ukuran> [| full]" → permintaan. Tanpa target → req undefined;
 * pilihan tak dikenal → error berisi daftar pilihan.
 */
export function parseRequest(text: string): { req?: SsRequest; error?: string } {
  const [target = '', ...rest] = text.split('|')
  const url = target.trim()
  if (!url) return {}
  if (!isUrl(url)) return { error: 'URL tidak valid. Kirim alamat http/https, mis. example.com.' }

  const tokens = rest.join(' ').trim().split(/\s+/).filter(Boolean)
  const fullPage = tokens.some((t) => /^(full|fullpage|full\s*page|seluruh)$/i.test(t))
  const spec = tokens.filter((t) => !/^(full|fullpage|full\s*page|seluruh)$/i.test(t)).join(' ')

  if (!spec) {
    const t = TEMPLATES.desktop!
    return { req: { url: withScheme(url), template: 'desktop', width: t.width, height: t.height, fullPage } }
  }
  const template = resolveTemplate(spec)
  if (template) {
    const t = TEMPLATES[template]!
    return { req: { url: withScheme(url), template, width: t.width, height: t.height, fullPage } }
  }
  const size = parseSize(spec)
  if (size) return { req: { url: withScheme(url), ...size, fullPage } }
  return {
    error: `Ukuran/template tidak dikenal: ${spec}\n\nTemplate: ${TEMPLATE_LIST}\nUkuran bebas: <lebar>x<tinggi>, mis. 1280x720 (${MIN_SIDE}–${MAX_WIDTH} × ${MIN_SIDE}–${MAX_HEIGHT})`
  }
}

// ---------------------------------------------------------------------------
// Host internal (SSRF): halaman lokal/server sendiri tidak boleh di-screenshot user publik
// ---------------------------------------------------------------------------

function ipv6Bytes(input: string): number[] | null {
  const ip = input.replace(/%.*$/, '')
  const idx = ip.indexOf('::')
  const head = idx >= 0 ? ip.slice(0, idx) : ip
  const tail = idx >= 0 ? ip.slice(idx + 2) : ''
  const headParts = head ? head.split(':') : []
  const tailParts = tail ? tail.split(':') : []
  let ipv4: number[] | null = null
  const lastParts = tailParts.length ? tailParts : headParts
  const last = lastParts.at(-1) ?? ''
  if (/^\d+\.\d+\.\d+\.\d+$/.test(last)) {
    ipv4 = last.split('.').map(Number)
    lastParts.pop()
  }
  const missing = 8 - headParts.length - tailParts.length - (ipv4 ? 2 : 0)
  if (missing < 0 || (idx < 0 && missing !== 0)) return null
  const groups = [...headParts, ...Array<string>(missing).fill('0'), ...tailParts].map((g) => (g ? parseInt(g, 16) : 0))
  if (groups.some((g) => Number.isNaN(g) || g < 0 || g > 0xffff)) return null
  const bytes = groups.flatMap((g) => [g >> 8, g & 0xff])
  if (ipv4) bytes.push(...ipv4)
  return bytes.length === 16 ? bytes : null
}

/** Alamat loopback/private/reserved (IPv4 & IPv6, termasuk yang tertanam di IPv6). */
export function isPrivateIp(input: string): boolean {
  const ip = input.replace(/%.*$/, '').replace(/^\[|\]$/g, '').toLowerCase()
  if (isIP(ip) === 4) {
    const [a = 0, b = 0] = ip.split('.').map(Number)
    return (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      a >= 224
    )
  }
  const bytes = ipv6Bytes(ip)
  // alamat yang tak terbaca dianggap tidak aman
  if (!bytes) return true
  const first16 = (n: number) => (bytes[n]! << 8) | bytes[n + 1]!
  if (bytes.every((x) => x === 0)) return true
  if (bytes.slice(0, 15).every((x) => x === 0) && bytes[15] === 1) return true
  // ::ffff:a.b.c.d (IPv4-mapped) dan ::a.b.c.d (IPv4-compatible)
  if (bytes.slice(0, 10).every((x) => x === 0) && ((bytes[10] === 0xff && bytes[11] === 0xff) || (bytes[10] === 0 && bytes[11] === 0))) {
    return isPrivateIp(bytes.slice(12).join('.'))
  }
  // 64:ff9b::/96 (NAT64) dan 2002::/16 (6to4) membawa IPv4
  if (first16(0) === 0x0064 && first16(2) === 0xff9b && bytes.slice(4, 12).every((x) => x === 0)) return isPrivateIp(bytes.slice(12).join('.'))
  if (first16(0) === 0x2002) return isPrivateIp(bytes.slice(2, 6).join('.'))
  return (
    (bytes[0]! & 0xfe) === 0xfc || // fc00::/7 (ULA)
    (bytes[0] === 0xfe && (bytes[1]! & 0xc0) === 0x80) || // fe80::/10 (link-local)
    (bytes[0] === 0xfe && (bytes[1]! & 0xc0) === 0xc0) || // fec0::/10 (site-local)
    bytes[0] === 0xff // ff00::/8 (multicast)
  )
}

/** Hostname menunjuk ke alamat internal? (diresolve; literal IP langsung diperiksa) */
export async function isPrivateHost(hostname: string): Promise<boolean> {
  let host = hostname.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '')
  host = host.replace(/%.*$/, '')
  if (!host || host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal')) return true
  if (isIP(host)) return isPrivateIp(host)
  try {
    const all = await lookup(host, { all: true, verbatim: true })
    return all.length === 0 || all.some((a) => isPrivateIp(a.address))
  } catch {
    // biarkan Chrome yang melaporkan domain tak dikenal
    return false
  }
}

// ---------------------------------------------------------------------------
// Render
// ---------------------------------------------------------------------------

export interface CaptureOptions {
  url: string
  width: number
  height: number
  scale: number
  userAgent: string
  mobile: boolean
  hasTouch: boolean
  fullPage: boolean
  /** tolak request ke host internal (untuk user selain owner) */
  guard: boolean
}

export interface CaptureResult {
  buffer: Buffer
  mime: 'image/png' | 'image/jpeg'
  title: string
  /** alamat akhir setelah redirect */
  url: string
  status: number | null
  width: number
  height: number
  /** halaman penuh lebih tinggi dari batas dan terpotong */
  truncated: boolean
  /** tinggi dokumen dan tinggi yang benar-benar diambil (px CSS, sebelum skala perangkat) */
  pageHeight: number
  clipHeight: number
  ms: number
}

/** Keputusan untuk satu request Chrome saat guard aktif. */
export type GuardDecision = 'allow' | 'private' | 'media'

/**
 * Bukan http/https (file:, data:, about:) atau host internal → 'private'; video/audio → 'media'.
 * `isPrivate` diinjeksikan supaya bisa diuji tanpa browser.
 */
export async function guardDecision(
  req: { url: string; resourceType: string; mainNavigation: boolean },
  isPrivate: (hostname: string) => Promise<boolean>
): Promise<GuardDecision> {
  let u: URL
  try {
    u = new URL(req.url)
  } catch {
    return 'private'
  }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return 'private'
  if (await isPrivate(u.hostname)) return 'private'
  if (req.resourceType === 'media') return 'media'
  return 'allow'
}

/** Navigasi utama diarahkan/beralih ke host internal yang diblokir. */
const ERROR_HOST_INTERNAL = 'HOST_INTERNAL'

/** Pesan error Chrome/playwright → kalimat singkat. */
export function friendlyError(err: unknown, guard: boolean): string {
  const message = String((err as Error)?.message ?? err)
  const m = /net::(ERR_[A-Z_]+)/.exec(message)
  const code = m?.[1]
  if (message === ERROR_HOST_INTERNAL) return 'Host internal/server sendiri tidak boleh di-screenshot.'
  if (code === 'ERR_NAME_NOT_RESOLVED') return 'Domain tidak ditemukan. Periksa alamatnya.'
  if (code === 'ERR_CONNECTION_REFUSED' || code === 'ERR_CONNECTION_RESET' || code === 'ERR_CONNECTION_CLOSED') return 'Server menolak koneksi.'
  if (code === 'ERR_TIMED_OUT' || code === 'ERR_CONNECTION_TIMED_OUT' || /timed? ?out|timeout/i.test(message)) return 'Halaman terlalu lama dimuat (waktu habis).'
  if (code && code.startsWith('ERR_CERT')) return 'Sertifikat situs tidak valid.'
  if (code === 'ERR_FAILED' && guard) return 'Host internal/server sendiri tidak boleh di-screenshot.'
  if (code === 'ERR_ABORTED') return 'Halaman memicu unduhan atau dibatalkan, bukan halaman web.'
  if (code === 'ERR_BLOCKED_BY_CLIENT' || code === 'ERR_ACCESS_DENIED') return 'Akses ke halaman ini diblokir.'
  if (code === 'ERR_TOO_MANY_REDIRECTS') return 'Halaman terjebak pengalihan (redirect loop).'
  if (code === 'ERR_INVALID_URL' || code === 'ERR_UNSAFE_PORT') return 'URL/port tidak didukung browser.'
  if (/Failed to create|Executable doesn't exist|chrome not found|distribution 'chrome' not found|install.*browser/i.test(message)) {
    return `Google Chrome tidak ditemukan di server. Pasang Chrome stabil, atau set environment CHROME_PATH ke lokasi biner chrome.${CHROME_PATH ? ` (CHROME_PATH sekarang: ${CHROME_PATH})` : ''}`
  }
  if (/Target closed|Target page, context or browser has been closed/.test(message)) return 'Render terputus (waktu habis).'
  const short = message.split('\n')[0]!.trim()
  return `Gagal me-render halaman: ${short.slice(0, 200)}`
}

/** Buka halaman di Chrome headless dan ambil gambarnya. */
export async function capture(opts: CaptureOptions): Promise<CaptureResult> {
  const started = Date.now()
  const viewport = { width: opts.width, height: opts.height }
  // Chrome menolak berjalan sebagai root tanpa --no-sandbox
  const args = ['--disable-gpu', '--disable-extensions', '--disable-background-networking', '--no-first-run', '--disable-dev-shm-usage', '--hide-scrollbars', '--force-color-profile=srgb']
  if (typeof process.getuid === 'function' && process.getuid() === 0) args.unshift('--no-sandbox')

  const browser = await chromium.launch({
    headless: true,
    args,
    ...(CHROME_PATH ? { executablePath: CHROME_PATH } : { channel: 'chrome' })
  })
  // pengaman batas waktu: browser ditutup → operasi yang sedang jalan melempar "Target closed"
  const timer = setTimeout(() => void browser.close().catch(() => undefined), PROCESS_TIMEOUT_MS)
  try {
    const contextOpts: BrowserContextOptions = {
      viewport,
      deviceScaleFactor: opts.scale,
      userAgent: opts.userAgent,
      isMobile: opts.mobile,
      hasTouch: opts.hasTouch,
      locale: 'id-ID',
      timezoneId: 'Asia/Jakarta',
      serviceWorkers: 'block',
      reducedMotion: 'reduce',
      acceptDownloads: false
    }
    const context = await browser.newContext(contextOpts)

    let blockedMain = false
    if (opts.guard) {
      // request apa pun (redirect, iframe, subresource) ke host internal dibatalkan
      const cache = new Map<string, Promise<boolean>>()
      const isPrivate = (hostname: string) => {
        if (!cache.has(hostname)) cache.set(hostname, isPrivateHost(hostname))
        return cache.get(hostname)!
      }
      await context.route('**/*', async (route) => {
        const request = route.request()
        const mainNavigation = request.isNavigationRequest() && request.frame() === mainFrame
        const decision = await guardDecision({ url: request.url(), resourceType: request.resourceType(), mainNavigation }, isPrivate)
        // hanya navigasi frame utama yang dianggap gagal; subresource internal dilewati saja
        if (decision === 'private' && mainNavigation) blockedMain = true
        if (decision !== 'allow') return route.abort()
        return route.continue()
      })
    }

    const page = await context.newPage()
    const mainFrame = page.mainFrame()
    page.setDefaultTimeout(NAV_TIMEOUT_MS)
    // dialog JS (alert/confirm) akan menggantungkan render
    page.on('dialog', (dialog) => void dialog.dismiss().catch(() => undefined))

    let status: number | null = null
    try {
      const resp = await page.goto(opts.url, { waitUntil: 'domcontentloaded', timeout: NAV_TIMEOUT_MS })
      status = resp?.status() ?? null
    } catch (err) {
      if (!blockedMain) throw err
      throw new Error(ERROR_HOST_INTERNAL)
    }
    if (blockedMain) throw new Error(ERROR_HOST_INTERNAL)
    await page.waitForLoadState('load', { timeout: IDLE_TIMEOUT_MS }).catch(() => undefined)
    await page.waitForLoadState('networkidle', { timeout: IDLE_TIMEOUT_MS }).catch(() => undefined)
    await Promise.race([
      page.evaluate(async () => {
        await (document as Document & { fonts?: FontFaceSet }).fonts?.ready
      }),
      new Promise((r) => setTimeout(r, FONT_TIMEOUT_MS))
    ])
    await page.waitForTimeout(250)

    let clip: { x: number; y: number; width: number; height: number } | undefined
    let pageHeight = viewport.height
    let truncated = false
    if (opts.fullPage) {
      pageHeight = await page.evaluate(() => Math.max(document.documentElement.scrollHeight, document.body?.scrollHeight ?? 0))
      const maxH = Math.min(MAX_FULL_HEIGHT, Math.floor(MAX_DEVICE_PIXELS / opts.scale))
      const h = Math.min(pageHeight, maxH)
      truncated = pageHeight > h
      clip = { x: 0, y: 0, width: viewport.width, height: Math.max(viewport.height, h) }
    }
    const shot = { fullPage: opts.fullPage, clip, animations: 'disabled' as const, caret: 'hide' as const, timeout: 20_000 }
    let buffer = await page.screenshot({ ...shot, type: 'png' })
    let mime: CaptureResult['mime'] = 'image/png'
    if (buffer.length > MAX_PNG_BYTES) {
      buffer = await page.screenshot({ ...shot, type: 'jpeg', quality: 88 })
      mime = 'image/jpeg'
    }
    const title = (await page.title().catch(() => '')).replace(/\s+/g, ' ').trim()
    await context.close().catch(() => undefined)
    return {
      buffer,
      mime,
      title: title.slice(0, 120),
      url: page.url(),
      status,
      width: Math.round((clip?.width ?? viewport.width) * opts.scale),
      height: Math.round((clip?.height ?? viewport.height) * opts.scale),
      truncated,
      pageHeight,
      clipHeight: clip?.height ?? viewport.height,
      ms: Date.now() - started
    }
  } finally {
    clearTimeout(timer)
    await browser.close().catch(() => undefined)
  }
}

// ---------------------------------------------------------------------------
// Antrean: satu Chrome pada satu waktu, permintaan lain menunggu giliran
// ---------------------------------------------------------------------------

interface QueueState {
  tail: Promise<unknown>
  waiting: number
}
const G = globalThis as typeof globalThis & { __yhSsQueue?: QueueState }

async function enqueue<T>(job: () => Promise<T>): Promise<T> {
  const state: QueueState = (G.__yhSsQueue ??= { tail: Promise.resolve(), waiting: 0 })
  if (state.waiting >= MAX_QUEUE) throw new Error('ANTREAN_PENUH')
  state.waiting++
  const previous = state.tail.catch(() => undefined)
  let release!: () => void
  state.tail = new Promise<void>((resolve) => (release = resolve))
  await previous
  try {
    return await job()
  } finally {
    state.waiting--
    release()
  }
}

// ---------------------------------------------------------------------------
// Teks
// ---------------------------------------------------------------------------

export function caption(r: CaptureResult, t: Pick<DeviceTemplate, 'label' | 'icon'>, fullPage: boolean): string {
  const lines = [`🌐 *${r.title || 'Tanpa judul'}*`]
  const warn = r.status && r.status >= 400 ? ` • ⚠️ HTTP ${r.status}` : ''
  lines.push(`${t.icon} ${t.label} ${r.width}×${r.height} • ${(r.ms / 1000).toFixed(1)} dtk • ${formatBytes(r.buffer.length)}${warn}`)
  if (fullPage && r.truncated) lines.push(`✂️ Halaman setinggi ${r.pageHeight} px, dipotong ke ${r.clipHeight} px`)
  lines.push(`🔗 ${r.url.length > 200 ? `${r.url.slice(0, 200)}…` : r.url}`)
  return lines.join('\n')
}

export function usage(prefix: string): string {
  return (
    `📸 *SSWEB — screenshot halaman web*\n` +
    `Pakai: ${prefix}ssweb <url> [| <template|lebarxtinggi> [| full]]\n\n` +
    `*Template* (ukuran layar + emulasi perangkat):\n` +
    `• desktop → 1920×1080 (default) • alias pc, laptop\n` +
    `• tablet → 768×1024, iPad • alias pad, ipad\n` +
    `• tablet landscape → 1024×768\n` +
    `• handphone → 390×844, iPhone • alias hp, phone, mobile\n` +
    `• android → 393×851, Pixel\n\n` +
    `*Ukuran bebas*: ${prefix}ssweb <url> | 1280x720 (mode desktop, tanpa emulasi perangkat)\n` +
    `*full*: tangkap seluruh halaman, bukan satu layar (maks ${MAX_FULL_HEIGHT} px)\n\n` +
    `Contoh: ${prefix}ssweb example.com | hp • ${prefix}ssweb example.com | tablet | full`
  )
}

// ---------------------------------------------------------------------------
// Command
// ---------------------------------------------------------------------------

const ssweb: Command = {
  name: 'ssweb',
  aliases: ['ssw', 'captureawebsite'],
  description: 'Screenshot halaman web (template desktop/tablet/handphone atau ukuran bebas)',
  usage: 'ssweb <url> [| <template|lebarxtinggi> [| full]]',
  cooldown: 10_000,
  details: [
    `Template: ${TEMPLATE_LIST} (alias: pc, laptop, pad, ipad, hp, phone, mobile). Default desktop 1920×1080.`,
    'Template juga mengemulasikan perangkat (user agent, mobile, sentuhan, ketajaman layar) agar situs menampilkan tampilan aslinya; ukuran bebas hanya mengubah ukuran layar.',
    `full = seluruh halaman (dipotong pada ${MAX_FULL_HEIGHT} px). Hasil > ${formatBytes(MAX_PNG_BYTES)} dikirim sebagai JPEG.`,
    'Hanya http/https. User selain owner tidak bisa menangkap alamat internal/lokal server.',
    'Butuh Google Chrome di server (environment CHROME_PATH untuk lokasi khusus).'
  ],
  async run({ m, rt, text, prefix, isOwner }: Ctx) {
    const { req, error } = parseRequest(text)
    if (!req) return void (await m.reply(error ? `⚠️ ${error}\n\n${usage(prefix)}` : usage(prefix)))
    if (!isOwner && (await isPrivateHost(new URL(req.url).hostname))) {
      return void (await m.reply('⚠️ Alamat internal/lokal server tidak boleh di-screenshot.'))
    }

    await m.react('📸').catch(() => undefined)
    try {
      const result = await enqueue(() => {
        const t = req.template ? TEMPLATES[req.template]! : CUSTOM_DEVICE
        return capture({
          url: req.url,
          width: req.width,
          height: req.height,
          fullPage: req.fullPage,
          guard: !isOwner,
          scale: t.scale,
          userAgent: t.userAgent,
          mobile: t.mobile,
          hasTouch: t.hasTouch
        })
      })
      const device = req.template ? { label: TEMPLATES[req.template]!.label, icon: TEMPLATES[req.template]!.icon } : { label: CUSTOM_DEVICE.label, icon: CUSTOM_DEVICE.icon }
      await m.send({ image: result.buffer, mimetype: result.mime, caption: caption(result, device, req.fullPage) })
      await m.react('✅').catch(() => undefined)
    } catch (err) {
      rt.logger.error({ err }, 'ssweb gagal')
      await m.react('❌').catch(() => undefined)
      await m.reply(
        (err as Error)?.message === 'ANTREAN_PENUH'
          ? `⏳ Antrean screenshot penuh (${MAX_QUEUE}). Coba lagi sebentar lagi.`
          : `❌ ${friendlyError(err, !isOwner)}`
      )
    }
  }
}

export default definePlugin({ commands: [ssweb] })

/** Diekspor untuk pengujian lokal (bukan bagian dari API plugin). */
export const __test = {
  parseRequest,
  parseSize,
  resolveTemplate,
  isPrivateIp,
  isPrivateHost,
  guardDecision,
  capture,
  caption,
  usage,
  enqueue,
  friendlyError,
  TEMPLATES
}
