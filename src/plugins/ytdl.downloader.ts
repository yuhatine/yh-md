/**
 * Name : YouTube Downloader
 * Usage : .ytdl <link> [resolusi]           → video + suara
 *         .yts <link> [format] [kualitas]   → hanya suara
 *         .ytv <link> [resolusi]            → hanya video, tanpa suara
 *         <command> <link> list             → daftar kualitas yang tersedia
 * Alat  : yt-dlp (metadata + unduh) dan FFmpeg (merge, konversi)
 *
 * Format dipilih sendiri dari metadata yt-dlp (bukan ekspresi -f yang ditebak),
 * jadi ukuran dan codec sudah diketahui sebelum unduhan dimulai. Video selalu
 * dikirim sebagai MP4 H.264/AAC agar bisa diputar di WhatsApp.
 */

import { spawn } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import type { WAMessage } from 'baileys'
import { definePlugin, type Command, type Ctx } from '../core/plugin.js'
import { formatBytes } from '../core/utils.js'

/** Binary yt-dlp (bisa dioverride lewat environment YTDLP_PATH). */
export const YTDLP = process.env.YTDLP_PATH || 'yt-dlp'
export const FFMPEG = process.env.FFMPEG_PATH || 'ffmpeg'
/**
 * File cookies Netscape opsional. IP server (datacenter) sering kena
 * "Sign in to confirm you're not a bot"; cookies akun YouTube biasanya
 * menjadi satu-satunya jalan keluar. Hanya path file, isi tidak pernah dicetak.
 */
export const COOKIES = process.env.YTDLP_COOKIES?.trim() || ''
/**
 * Runtime JavaScript opsional untuk ekstraksi YouTube (mis. "node" atau "deno:/usr/bin/deno").
 * Tanpa ini yt-dlp tetap jalan (hanya peringatan "some formats may be missing"; teramati hanya
 * format 360p gabungan/itag 18 yang hilang) tetapi lebih cepat ±3 dtk per ekstraksi. Aktifkan
 * bila yt-dlp mulai mewajibkan runtime atau format penting hilang.
 */
export const JS_RUNTIME = process.env.YTDLP_JS_RUNTIME?.trim() || ''

/** Satu proxy yt-dlp secara eksplisit (format http://user:pass@host:port). */
export const PROXY_OVERRIDE = process.env.YTDLP_PROXY?.trim() || ''
/** Daftar proxy diperlakukan sebagai kredensial: hanya file lokal, tidak dicetak ke chat/log. */
const PROXY_FILE = process.env.YTDLP_PROXIES_FILE?.trim() || path.resolve(process.cwd(), 'proxies.txt')

function readProxies(): string[] {
  if (PROXY_OVERRIDE) return [PROXY_OVERRIDE]
  if (!existsSync(PROXY_FILE)) return []
  try {
    return readFileSync(PROXY_FILE, 'utf8')
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line && !line.startsWith('#') && /^(?:https?|socks[45]h?):\/\/\S+$/i.test(line))
      .slice(0, 2000)
  } catch {
    return []
  }
}

// Dipilih sekali per proses, supaya metadata, unduhan, dan fragment memakai IP yang sama.
const PROXIES = readProxies()
const ACTIVE_PROXY = PROXIES.length ? PROXIES[Math.floor(Math.random() * PROXIES.length)]! : ''

/** Samarkan kredensial proxy bila pesan error perlu dibaca/logged. */
export function redactProxy(value: string): string {
  try {
    const u = new URL(value)
    if (u.username || u.password) {
      u.username = '***'
      u.password = '***'
    }
    return u.href
  } catch {
    return value.replace(/\/\/[^\s/@]+@/g, '//***@')
  }
}

const DEFAULT_HEIGHT = 720
const DEFAULT_KBPS = 128
const MIN_KBPS = 32
const MAX_KBPS = 320
/** Ukuran hasil maksimal yang masih dikirim. */
const MAX_RESULT_BYTES = 100 * 1024 * 1024
/** Di atas ini video/audio dikirim sebagai dokumen, bukan pesan media. */
const MAX_INLINE_BYTES = 40 * 1024 * 1024
/** Video yang harus di-transcode dan lebih panjang dari ini dilewati (terlalu lama). */
const MAX_TRANSCODE_SECONDS = 15 * 60
const META_TIMEOUT_MS = 60_000
const PROCESS_TIMEOUT_MS = 20 * 60_000
const PROGRESS_MS = 10_000
const MAX_CONCURRENT = 2

const YT_HOSTS = new Set(['youtube.com', 'youtu.be', 'youtube-nocookie.com'])

// ---------------------------------------------------------------------------
// Format audio yang bisa dijadikan output (.yts)
// ---------------------------------------------------------------------------

export interface AudioFormat {
  label: string
  /** ekstensi file hasil */
  ext: string
  mime: string
  /** encoder ffmpeg */
  codec: string
  /** paksa container lewat -f (selain yang tersirat dari ekstensi) */
  mux?: string
  lossless?: boolean
  /** bitrate tidak berlaku (lossless atau encoder bitrate tetap) */
  noQuality?: boolean
  /** dikirim sebagai pesan audio yang bisa diputar; false = dokumen */
  playable: boolean
  /** codec sumber yt-dlp yang bisa disalin tanpa re-encode */
  source?: RegExp
  /** perkiraan ukuran relatif terhadap PCM 48 kHz stereo 16-bit */
  sizeFactor: number
  /** opsi encoder tambahan (mis. -strict experimental, -ar 8000 -ac 1) */
  args?: string[]
  /** bitrate encoder yang tetap, ketika kualitas tidak berlaku */
  fixedKbps?: number
}

const PCM_FACTOR = 1
const COMPRESSED_LOSSLESS_FACTOR = 0.6

export const AUDIO_FORMATS: Record<string, AudioFormat> = {
  mp3: { label: 'MP3', ext: 'mp3', mime: 'audio/mpeg', codec: 'libmp3lame', playable: true, sizeFactor: 0 },
  m4a: {
    label: 'M4A (AAC)',
    ext: 'm4a',
    mime: 'audio/mp4',
    codec: 'aac',
    playable: true,
    source: /^mp4a/i,
    sizeFactor: 0
  },
  aac: { label: 'AAC', ext: 'aac', mime: 'audio/aac', codec: 'aac', playable: true, sizeFactor: 0 },
  opus: {
    label: 'Opus',
    ext: 'opus',
    mime: 'audio/ogg; codecs=opus',
    codec: 'libopus',
    playable: true,
    source: /^opus/i,
    sizeFactor: 0
  },
  ogg: {
    label: 'Ogg Vorbis',
    ext: 'ogg',
    mime: 'audio/ogg',
    codec: 'libvorbis',
    playable: true,
    source: /^vorbis/i,
    sizeFactor: 0
  },
  webm: {
    label: 'WebM Opus',
    ext: 'webm',
    mime: 'audio/webm',
    codec: 'libopus',
    mux: 'webm',
    playable: false,
    source: /^opus/i,
    sizeFactor: 0
  },
  wav: { label: 'WAV', ext: 'wav', mime: 'audio/wav', codec: 'pcm_s16le', lossless: true, noQuality: true, playable: false, sizeFactor: PCM_FACTOR },
  flac: { label: 'FLAC', ext: 'flac', mime: 'audio/flac', codec: 'flac', lossless: true, noQuality: true, playable: false, sizeFactor: COMPRESSED_LOSSLESS_FACTOR },
  alac: {
    label: 'ALAC',
    ext: 'm4a',
    mime: 'audio/mp4; codecs=alac',
    codec: 'alac',
    mux: 'ipod',
    lossless: true,
    noQuality: true,
    playable: false,
    sizeFactor: COMPRESSED_LOSSLESS_FACTOR
  },
  aiff: { label: 'AIFF', ext: 'aiff', mime: 'audio/aiff', codec: 'pcm_s16be', lossless: true, noQuality: true, playable: false, sizeFactor: PCM_FACTOR },
  wma: { label: 'WMA', ext: 'wma', mime: 'audio/x-ms-wma', codec: 'wmav2', playable: false, sizeFactor: 0 },
  ac3: { label: 'AC-3', ext: 'ac3', mime: 'audio/ac3', codec: 'ac3', playable: false, sizeFactor: 0 },
  eac3: { label: 'E-AC-3', ext: 'eac3', mime: 'audio/eac3', codec: 'eac3', playable: false, sizeFactor: 0 },
  mka: { label: 'MKA (AAC)', ext: 'mka', mime: 'audio/x-matroska', codec: 'aac', mux: 'matroska', playable: false, sizeFactor: 0 },
  caf: { label: 'CAF', ext: 'caf', mime: 'audio/x-caf', codec: 'pcm_s16le', lossless: true, noQuality: true, playable: false, sizeFactor: PCM_FACTOR },
  dts: { label: 'DTS', ext: 'dts', mime: 'audio/vnd.dts', codec: 'dca', args: ['-strict', 'experimental'], noQuality: true, fixedKbps: 1411.2, playable: false, sizeFactor: 0 },
  amr: {
    label: 'AMR',
    ext: 'amr',
    mime: 'audio/amr',
    codec: 'libopencore_amrnb',
    // encoder ini hanya menerima 8000 Hz mono
    args: ['-ar', '8000', '-ac', '1'],
    noQuality: true,
    fixedKbps: 12.2,
    playable: false,
    sizeFactor: 0
  },
  wv: { label: 'WavPack', ext: 'wv', mime: 'audio/x-wavpack', codec: 'wavpack', lossless: true, noQuality: true, playable: false, sizeFactor: COMPRESSED_LOSSLESS_FACTOR },
  tta: { label: 'TTA', ext: 'tta', mime: 'audio/x-tta', codec: 'tta', lossless: true, noQuality: true, playable: false, sizeFactor: COMPRESSED_LOSSLESS_FACTOR }
}

const AUDIO_ALIASES: Record<string, string> = {
  mpeg: 'mp3',
  wave: 'wav',
  aif: 'aiff',
  vorbis: 'ogg',
  oga: 'ogg',
  weba: 'webm',
  m4b: 'm4a',
  'x-wavpack': 'wv'
}

const NAMED_KBPS: Record<string, number> = { low: 64, medium: 128, high: 192, best: 320, max: 320 }

// ---------------------------------------------------------------------------
// Tipe metadata yt-dlp (hanya field yang dipakai)
// ---------------------------------------------------------------------------

export interface YtFormat {
  format_id: string
  ext: string
  protocol?: string
  vcodec?: string | null
  acodec?: string | null
  height?: number | null
  width?: number | null
  fps?: number | null
  tbr?: number | null
  vbr?: number | null
  abr?: number | null
  filesize?: number | null
  filesize_approx?: number | null
  format_note?: string
  dynamic_range?: string | null
  has_drm?: boolean
}

export interface YtInfo {
  id?: string
  title?: string
  duration?: number | null
  uploader?: string
  channel?: string | null
  webpage_url?: string
  is_live?: boolean
  live_status?: string
  _type?: string
  formats?: YtFormat[]
  [key: string]: unknown
}

// ---------------------------------------------------------------------------
// Parsing input
// ---------------------------------------------------------------------------

/** Token link YouTube → URL ternormalisasi; selain itu null. */
export function parseYoutubeUrl(token: string): string | null {
  // tanda baca yang ikut tersalin dari chat, di depan maupun belakang link
  const raw = token.replace(/^[(\[{<"'`*_~]+/, '').replace(/[)\]}>.,;:?!"'*_~]+$/, '')
  if (!raw) return null
  const candidate = /^[a-z][a-z\d+.-]*:/i.test(raw) ? raw : `https://${raw}`
  try {
    const u = new URL(candidate)
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null
    const host = u.hostname.toLowerCase().replace(/^(www|m|music)\./, '')
    return YT_HOSTS.has(host) ? u.href : null
  } catch {
    return null
  }
}

/** Pecah teks command menjadi link + token pilihan lain. */
export function splitInput(text: string): { url: string; rest: string[] } | null {
  const tokens = text.trim().split(/\s+/).filter(Boolean)
  for (const [i, token] of tokens.entries()) {
    const url = parseYoutubeUrl(token)
    if (url) return { url, rest: tokens.filter((_, j) => j !== i) }
  }
  return null
}

export type HeightChoice = { kind: 'best' } | { kind: 'max'; height: number }

/** Resolusi yang dikenal (piksel sisi pendek); di luar ini token ditolak agar tidak salah paham. */
const KNOWN_HEIGHTS = new Set([144, 240, 360, 480, 720, 1080, 1440, 2160, 4320])
const NAMED_HEIGHTS: Record<string, number> = { '2k': 1440, '4k': 2160, '8k': 4320 }
export const HEIGHT_LIST = [...KNOWN_HEIGHTS].join(', ')

/** Token resolusi → batas tinggi, 'best', atau null bila tidak dikenal. */
export function resolveHeight(token: string): HeightChoice | null {
  const t = token.toLowerCase()
  if (t === 'best' || t === 'highest' || t === 'max') return { kind: 'best' }
  if (t in NAMED_HEIGHTS) return { kind: 'max', height: NAMED_HEIGHTS[t]! }
  const m = /^(\d{3,4})p?$/.exec(t)
  if (!m) return null
  const n = Number(m[1])
  return KNOWN_HEIGHTS.has(n) ? { kind: 'max', height: n } : null
}

export function resolveAudioFormat(token: string): AudioFormat | null {
  const t = token.toLowerCase().replace(/^\./, '')
  return AUDIO_FORMATS[AUDIO_ALIASES[t] ?? t] ?? null
}

/** Token kualitas → kbps, atau null bila tidak dikenal. */
export function resolveQuality(token: string): number | null {
  const t = token.toLowerCase()
  if (t in NAMED_KBPS) return NAMED_KBPS[t]!
  const m = /^(\d{2,3})(?:k|kbps|kbit\/?s)?$/.exec(t)
  if (!m) return null
  const n = Number(m[1])
  return n >= MIN_KBPS && n <= MAX_KBPS ? n : null
}

// ---------------------------------------------------------------------------
// Pemilihan format
// ---------------------------------------------------------------------------

const hasVideo = (f: YtFormat): boolean => Boolean(f.vcodec) && f.vcodec !== 'none'
const hasAudio = (f: YtFormat): boolean => Boolean(f.acodec) && f.acodec !== 'none'
/** vcodec/acodec tidak dilaporkan extractor (mis. link file langsung). */
const unknownStreams = (f: YtFormat): boolean =>
  !f.vcodec && !f.acodec && !/storyboard|sb\d/i.test(f.format_note ?? '') && f.ext !== 'mhtml'

export const isH264 = (f: YtFormat): boolean => /^(avc|h\.?264)/i.test(f.vcodec ?? '')
export const isAac = (f: YtFormat): boolean => /^mp4a/i.test(f.acodec ?? '')

function videoCodecLabel(f: YtFormat): string {
  if (isH264(f)) return 'H.264'
  if (/^(vp0?9|vp09)/i.test(f.vcodec ?? '')) return 'VP9'
  if (/^av01/i.test(f.vcodec ?? '')) return 'AV1'
  return 'Lain'
}

const videoRank = (f: YtFormat): number => (isH264(f) ? 0 : /^(vp0?9|vp09)/i.test(f.vcodec ?? '') ? 1 : /^av01/i.test(f.vcodec ?? '') ? 2 : 3)
const audioRank = (f: YtFormat): number => (isAac(f) ? 0 : 1)
const protocolRank = (f: YtFormat): number => {
  const p = f.protocol ?? ''
  return p === 'https' || p === 'http' ? 0 : /^m3u8/.test(p) ? 1 : 2
}
const hdrRank = (f: YtFormat): number => (f.dynamic_range && f.dynamic_range !== 'SDR' ? 1 : 0)
const bitrate = (f: YtFormat): number => f.abr ?? f.vbr ?? f.tbr ?? 0

/**
 * Resolusi yang dimaksud user ("1080p") = sisi pendek frame. yt-dlp melaporkan
 * dimensi asli, jadi video vertikal (1080x1920) punya height 1920.
 */
export function frameHeight(f: YtFormat): number {
  const h = f.height ?? 0
  const w = f.width ?? 0
  return w > 0 ? Math.min(w, h) : h
}

/** Ukuran format: dari metadata, atau tbr × durasi bila tidak ada. 0 kalau tidak ada/tidak diketahui. */
export function estimateBytes(f: YtFormat | undefined, duration: number): number {
  if (!f) return 0
  const known = f.filesize ?? f.filesize_approx
  if (known) return known
  const kbps = f.tbr || (f.vbr || 0) + (f.abr || 0)
  return kbps > 0 && duration > 0 ? ((kbps * 1000 * duration) / 8) : 0
}

/** Urutan terbaik lebih dulu: tertinggi, SDR, tanpa transcode, fps, protokol, terkecil. */
function compareVideo(a: YtFormat, b: YtFormat): number {
  return (
    frameHeight(b) - frameHeight(a) ||
    hdrRank(a) - hdrRank(b) ||
    videoRank(a) - videoRank(b) ||
    (b.fps ?? 0) - (a.fps ?? 0) ||
    protocolRank(a) - protocolRank(b) ||
    estimateBytes(a, 0) - estimateBytes(b, 0)
  )
}

function compareAudio(a: YtFormat, b: YtFormat): number {
  return audioRank(a) - audioRank(b) || bitrate(b) - bitrate(a) || protocolRank(a) - protocolRank(b)
}

/** Sumber untuk di-encode ulang: bitrate tertinggi lebih dulu (codec/container sumber tak penting). */
function compareAudioBitrate(a: YtFormat, b: YtFormat): number {
  return bitrate(b) - bitrate(a) || protocolRank(a) - protocolRank(b)
}

export interface VideoPlan {
  video: YtFormat
  /** format audio yang di-merge ke video (hanya .ytdl) */
  audio?: YtFormat
  /** video harus di-encode ulang ke H.264 */
  transcodeVideo: boolean
  /** audio harus di-encode ulang ke AAC */
  transcodeAudio: boolean
  bytes: number
}

export interface PickOptions {
  /** null = tertinggi yang tersedia */
  height: number | null
  withAudio: boolean
  duration: number
  maxBytes?: number
}

/** Pilih format video (dan audio pelengkap) terbaik yang muat di batas ukuran. */
export function pickVideo(
  formats: YtFormat[],
  opts: PickOptions
): { plan?: VideoPlan; error?: string; smallest?: number } {
  const maxBytes = opts.maxBytes ?? MAX_RESULT_BYTES
  const usable = formats.filter((f) => !f.has_drm)
  const videoOnly = usable.filter((f) => hasVideo(f) && !hasAudio(f) && frameHeight(f) > 0)
  const combined = usable.filter((f) => (hasVideo(f) && hasAudio(f)) || unknownStreams(f))
  const audios = usable.filter((f) => !hasVideo(f) && hasAudio(f)).sort(compareAudio)

  let smallest = 0
  let skippedLongTranscode = false
  for (const pool of [videoOnly, combined]) {
    const fits = pool
      .filter((f) => opts.height === null || frameHeight(f) <= opts.height)
      .filter((f) => {
        // meng-encode video panjang ke H.264 bisa melewati batas waktu proses
        if (opts.duration <= MAX_TRANSCODE_SECONDS || videoRank(f) === 0) return true
        skippedLongTranscode = true
        return false
      })
      .sort(compareVideo)
    for (const video of fits) {
      const size = estimateBytes(video, opts.duration)
      const needAudio = opts.withAudio && pool === videoOnly
      // audio terbaik yang masih muat bersama video; bila tak ada, audio terkecil dipakai untuk pesan ukuran
      const audio = needAudio ? audios.find((a) => size + estimateBytes(a, opts.duration) <= maxBytes) : undefined
      const fallbackAudio = needAudio && !audio ? audios.at(-1) : undefined
      const total = size + estimateBytes(audio ?? fallbackAudio, opts.duration)
      if (total > maxBytes) {
        smallest = smallest ? Math.min(smallest, total) : total
        continue
      }
      return {
        plan: {
          video,
          audio,
          transcodeVideo: videoRank(video) !== 0,
          transcodeAudio: Boolean(audio && !isAac(audio)),
          bytes: total
        }
      }
    }
  }
  if (skippedLongTranscode) {
    return {
      smallest,
      error: `Video lebih dari ${MAX_TRANSCODE_SECONDS / 60} menit dan resolusi itu hanya tersedia VP9/AV1 (perlu di-encode ulang, terlalu lama). Pilih resolusi yang punya H.264.`
    }
  }
  return {
    smallest,
    error: smallest
      ? `Ukuran terkecil yang tersedia ${formatBytes(smallest)}, melebihi batas ${formatBytes(maxBytes)}.`
      : 'Tidak ada format video yang bisa diunduh dari link ini.'
  }
}

export interface AudioPlan {
  source: YtFormat
  target: AudioFormat
  /** kbps hasil encode; null bila tidak berlaku */
  kbps: number | null
  /** stream copy tanpa re-encode */
  copy: boolean
  /** perkiraan ukuran hasil, 0 kalau tidak diketahui */
  bytes: number
  /** teks kualitas untuk caption, mis. "128 kbps" / "lossless" */
  quality: string
}

/** Pilih sumber audio dan cara mengubahnya menjadi format yang diminta. */
export function planAudio(
  formats: YtFormat[],
  opts: { target: AudioFormat; kbps: number | null; duration: number; maxBytes?: number }
): { plan?: AudioPlan; error?: string } {
  const maxBytes = opts.maxBytes ?? MAX_RESULT_BYTES
  const audios = formats.filter((f) => !f.has_drm && !hasVideo(f) && hasAudio(f))
  if (!audios.length) return { error: 'Tidak ada aliran audio yang bisa diunduh dari link ini.' }

  const target = opts.target
  const copyable = Boolean(target.source) && opts.kbps === null && !target.noQuality
  const pool = copyable ? audios.filter((f) => target.source!.test(f.acodec ?? '')) : []
  const source = (pool.length ? pool : audios).slice().sort(pool.length ? compareAudio : compareAudioBitrate)[0]!

  const copy = pool.length > 0
  const kbps: number | null = copy || target.noQuality ? null : opts.kbps ?? DEFAULT_KBPS
  const outKbps = kbps ?? target.fixedKbps ?? null
  const bytes = copy
    ? estimateBytes(source, opts.duration)
    : target.sizeFactor > 0
      ? opts.duration * 192_000 * target.sizeFactor
      : outKbps
        ? ((outKbps * 1000 * opts.duration) / 8)
        : 0
  if (bytes > maxBytes) {
    return {
      error: `Hasil ${target.label} diperkirakan ${formatBytes(bytes)}, melebihi batas ${formatBytes(maxBytes)}. ${
        target.sizeFactor || target.fixedKbps ? 'Pilih format lossy (mp3, m4a, opus).' : 'Pilih kualitas lebih rendah.'
      }`
    }
  }
  const quality = copy
    ? `sumber ~${Math.round(bitrate(source))} kbps`
    : target.lossless
      ? 'lossless'
      : outKbps
        ? `${Math.round(outKbps)} kbps${target.fixedKbps ? ' (tetap)' : ''}`
        : ''
  return { plan: { source, target, kbps, copy, bytes, quality } }
}

/** Resolusi unik dari format video, tertinggi lebih dulu. */
export interface QualityRow {
  height: number
  fps: number
  codecs: string[]
  /** true bila ada H.264 (tanpa transcode) */
  h264: boolean
  bytes: number
}

export function videoQualities(formats: YtFormat[], duration: number): QualityRow[] {
  const videoOnly = formats.filter((f) => !f.has_drm && hasVideo(f) && !hasAudio(f))
  const pool = videoOnly.length
    ? videoOnly
    : formats.filter((f) => !f.has_drm && ((hasVideo(f) && hasAudio(f)) || unknownStreams(f)))
  const best = pool.slice().sort(compareVideo)
  const rows = new Map<number, QualityRow>()
  for (const f of best) {
    const h = frameHeight(f)
    if (!h) continue
    const row = rows.get(h)
    if (!row) {
      rows.set(h, {
        height: h,
        fps: f.fps ?? 0,
        codecs: [videoCodecLabel(f)],
        h264: isH264(f),
        bytes: estimateBytes(f, duration)
      })
      continue
    }
    row.fps = Math.max(row.fps, f.fps ?? 0)
    row.h264 ||= isH264(f)
    if (!row.codecs.includes(videoCodecLabel(f))) row.codecs.push(videoCodecLabel(f))
  }
  return [...rows.values()].sort((a, b) => b.height - a.height)
}

/** Ringkasan sumber audio, mis. ["m4a 128 kbps", "opus ~160 kbps"]. */
export function audioSources(formats: YtFormat[]): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const f of formats.filter((x) => !x.has_drm && !hasVideo(x) && hasAudio(x)).sort(compareAudio)) {
    const kind = isAac(f) ? 'm4a' : /opus/i.test(f.acodec ?? '') ? 'opus' : /vorbis/i.test(f.acodec ?? '') ? 'vorbis' : (f.ext ?? 'audio')
    const kbps = Math.round(bitrate(f))
    const label = `${kind} ${kbps ? `~${kbps} kbps` : ''}`.trim()
    if (!seen.has(label)) {
      seen.add(label)
      out.push(label)
    }
  }
  return out
}

// ---------------------------------------------------------------------------
// Teks
// ---------------------------------------------------------------------------

const clip = (s: string, n: number): string => (s.length <= n ? s : `${s.slice(0, n - 1)}…`)

export function clock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const sec = s % 60
  const pad = (n: number) => String(n).padStart(2, '0')
  return h ? `${h}:${pad(m)}:${pad(sec)}` : `${m}:${pad(sec)}`
}

function shortLink(info: YtInfo): string {
  return info.id ? `https://youtu.be/${info.id}` : info.webpage_url ?? ''
}

function headerLine(info: YtInfo): string {
  const by = info.uploader || info.channel || ''
  const dur = info.duration ? clock(info.duration) : '-'
  return `⏱ ${dur}${by ? ` • ${clip(by, 40)}` : ''}`
}

export function videoListText(info: YtInfo, prefix: string): string {
  const duration = info.duration ?? 0
  const rows = videoQualities(info.formats ?? [], duration)
  const audios = audioSources(info.formats ?? [])
  const lines = rows.slice(0, 12).map((r) => {
    const size = r.bytes ? ` · ~${formatBytes(r.bytes)}` : ''
    const big = r.bytes > MAX_RESULT_BYTES ? ' ⚠️' : ''
    return `• ${r.height}p${r.fps > 30 ? ` ${r.fps}fps` : ''} · ${r.codecs.join('/')}${size}${big}`
  })
  return (
    `🎬 *${clip(info.title || 'Video', 80)}*\n${headerLine(info)}\n\n` +
    `📊 *Resolusi tersedia*\n${lines.join('\n') || '-'}\n\n` +
    `🎧 Audio: ${audios.join(' · ') || '-'}\n` +
    `_⚠️ = di atas ${formatBytes(MAX_RESULT_BYTES)}_\n\n` +
    `Unduh: ${prefix}ytdl <link> <resolusi> (dengan suara)\n` +
    `${prefix}ytv <link> <resolusi> (tanpa suara) • ${prefix}yts <link> (suara saja)`
  )
}

export function audioListText(info: YtInfo, prefix: string): string {
  const audios = audioSources(info.formats ?? [])
  return (
    `🎵 *${clip(info.title || 'Audio', 80)}*\n${headerLine(info)}\n\n` +
    `🎧 *Sumber audio di video ini*\n${audios.map((a) => `• ${a}`).join('\n') || '-'}\n\n` +
    `📜 *Format output*\n${Object.keys(AUDIO_FORMATS).join(', ')}\n\n` +
    `🎚 *Kualitas (format lossy)*\nlow 64k · medium 128k · high 192k · best 320k · atau 32k–320k\n` +
    `_Tanpa kualitas: m4a/opus/ogg/webm disalin dari sumber tanpa re-encode; lossless (wav, flac, alac, aiff, caf, wv, tta) dan amr tanpa pilihan kualitas._\n\n` +
    `Contoh: ${prefix}yts <link> m4a · ${prefix}yts <link> mp3 320k · ${prefix}yts <link> flac`
  )
}

// ---------------------------------------------------------------------------
// Proses anak
// ---------------------------------------------------------------------------

class ToolError extends Error {
  constructor(
    message: string,
    readonly stderr: string,
    readonly missing = false
  ) {
    super(message)
  }
}

interface RunOptions {
  timeoutMs: number
  /** simpan stdout (default); false = hanya teruskan baris ke onLine */
  collect?: boolean
  maxBytes?: number
  onLine?: (line: string) => void
}

function killTree(child: { pid?: number | undefined; kill: (signal: NodeJS.Signals) => boolean }): void {
  try {
    if (child.pid) process.kill(-child.pid, 'SIGKILL')
    else child.kill('SIGKILL')
  } catch {
    try {
      child.kill('SIGKILL')
    } catch {
      // proses sudah mati
    }
  }
}

/** Jalankan proses tanpa shell; argumen selalu array sehingga input user tidak bisa menyuntik opsi. */
function runTool(cmd: string, args: string[], opts: RunOptions): Promise<{ stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    let child
    try {
      child = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'], detached: true })
    } catch (err) {
      return reject(err)
    }
    const collect = opts.collect !== false
    const max = opts.maxBytes ?? 64 * 1024 * 1024
    const lines: string[] = []
    let pending = ''
    let outBytes = 0
    let errText = ''
    let timedOut = false
    let overflow = false
    const timer = setTimeout(() => {
      timedOut = true
      killTree(child)
    }, opts.timeoutMs)

    child.stdout.setEncoding('utf8')
    child.stdout.on('data', (chunk: string) => {
      outBytes += chunk.length
      if (outBytes > max) {
        overflow = true
        killTree(child)
        return
      }
      // setEncoding('utf8') sudah menyatukan karakter yang terpotong di batas chunk
      const parts = (pending + chunk).split('\n')
      pending = parts.pop() ?? ''
      for (const line of parts) {
        if (collect) lines.push(line)
        opts.onLine?.(line)
      }
    })
    child.stderr.setEncoding('utf8')
    child.stderr.on('data', (chunk: string) => {
      errText = (errText + chunk).slice(-8000)
    })
    child.on('error', (err) => {
      clearTimeout(timer)
      reject(err)
    })
    child.on('close', (code) => {
      clearTimeout(timer)
      if (code === 0 && !timedOut && !overflow) {
        if (pending) {
          if (collect) lines.push(pending)
          opts.onLine?.(pending)
        }
        return resolve({ stdout: lines.join('\n'), stderr: errText })
      }
      const reason = timedOut
        ? `melewati batas waktu ${Math.round(opts.timeoutMs / 60_000)} menit`
        : overflow
          ? 'menghasilkan keluaran yang terlalu besar'
          : `keluar dengan kode ${code}`
      reject(new ToolError(`${path.basename(cmd)} ${reason}`, errText))
    })
  })
}

/** Argumen yang berlaku untuk semua pemanggilan yt-dlp. */
function baseArgs(): string[] {
  const args = ['--no-playlist', '--playlist-items', '1', '--no-warnings', '--socket-timeout', '30', '--retries', '5', '--fragment-retries', '5']
  if (JS_RUNTIME) args.push('--js-runtimes', JS_RUNTIME)
  if (COOKIES && existsSync(COOKIES)) args.push('--cookies', COOKIES)
  if (ACTIVE_PROXY) args.push('--proxy', ACTIVE_PROXY)
  return args
}

/** Direktori ffmpeg untuk yt-dlp (diperlukan saat menggabungkan video + audio). */
function ffmpegDir(): string | null {
  const dir = path.dirname(FFMPEG)
  return dir && dir !== '.' ? dir : null
}

export function videoSpec(plan: VideoPlan): string {
  return plan.audio ? `${plan.video.format_id}+${plan.audio.format_id}` : plan.video.format_id
}

/** Metadata video (`yt-dlp -J`) tanpa mengunduh apa pun. */
export async function fetchInfo(url: string): Promise<YtInfo> {
  const { stdout } = await runTool(YTDLP, [...baseArgs(), '-J', '--', url], { timeoutMs: META_TIMEOUT_MS })
  return JSON.parse(stdout) as YtInfo
}

/** Masalah yang sudah ketahuan dari metadata, sebelum unduhan dimulai. */
export function inspectInfo(info: YtInfo): string | null {
  // -J mengembalikan array utk playlist, atau objek _type playlist/multi_video utk entri majemuk
  if (Array.isArray(info) || Array.isArray(info.entries) || (info._type && info._type !== 'video')) {
    return 'Link ini playlist/daftar video. Kirim link satu video saja.'
  }
  if (info.is_live || info.live_status === 'is_live') {
    return 'Video live/siaran langsung tidak bisa diunduh.'
  }
  if (!info.formats?.length) return 'Tidak ada format media yang bisa diunduh dari link ini.'
  return null
}

interface Progress {
  percent: string
  speed: string
  eta: string
}

/** Unduh format yang sudah dipilih; mengembalikan path file hasil. */
export async function download(
  url: string,
  spec: string,
  dir: string,
  onProgress: (p: Progress) => void
): Promise<string> {
  const args = [
    ...baseArgs(),
    '--quiet',
    '--progress',
    '--newline',
    '--progress-delta',
    '2',
    '--progress-template',
    'download:%(progress._percent_str)s|%(progress._speed_str)s|%(progress._eta_str)s',
    ...(ffmpegDir() ? ['--ffmpeg-location', ffmpegDir()!] : []),
    '-f',
    spec,
    '-o',
    path.join(dir, 'media.%(ext)s'),
    '--print',
    'after_move:filepath',
    '--',
    url
  ]
  let file = ''
  const { stdout } = await runTool(YTDLP, args, {
    timeoutMs: PROCESS_TIMEOUT_MS,
    collect: false,
    onLine: (line) => {
      // yt-dlp membuang prefiks "download:" dari template, jadi barisnya: " 71.7%|235.89KiB/s|00:01"
      const m = PROGRESS_LINE.exec(line)
      if (m) {
        onProgress({ percent: m[1]!.trim(), speed: nice(m[2]!), eta: nice(m[3]!) })
        return
      }
      if (line.trim()) file = line.trim()
    }
  })
  return file || stdout.trim()
}

const PROGRESS_LINE = /^\s*([\d.]+%)\|([^|]*)\|(.*)$/
/** Buang placeholder ETA/kecepatan dari yt-dlp ("Unknown", "NA", "N/A"). */
export function nice(value: string): string {
  const v = value.trim()
  return !v || /^(n\/?a|unknown|null|-)$/i.test(v) ? '' : v
}

/** Jalankan ffmpeg; hasil ditulis ke outPath. */
async function ffmpeg(args: string[]): Promise<void> {
  await runTool(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-nostdin', ...args], { timeoutMs: PROCESS_TIMEOUT_MS })
}

/** Video → MP4 H.264 (+AAC bila bersuara); hanya meng-encode ulang bagian yang perlu. */
export async function normalizeVideo(input: string, outPath: string, plan: VideoPlan, withAudio: boolean): Promise<void> {
  const video: string[] = plan.transcodeVideo
    ? ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '23', '-pix_fmt', 'yuv420p']
    : ['-c:v', 'copy']
  const audio: string[] = !withAudio
    ? ['-an']
    : plan.transcodeAudio
      ? ['-c:a', 'aac', '-b:a', '128k']
      : ['-c:a', 'copy']
  await ffmpeg([
    '-y',
    '-i',
    input,
    '-map',
    '0:v:0',
    ...(withAudio ? ['-map', '0:a:0?'] : []),
    ...video,
    ...audio,
    '-movflags',
    '+faststart',
    '-f',
    'mp4',
    outPath
  ])
}

/** Audio sumber → format yang diminta. */
export async function convertAudio(input: string, outPath: string, plan: AudioPlan): Promise<void> {
  const t = plan.target
  await ffmpeg([
    '-y',
    '-i',
    input,
    '-vn',
    '-map_metadata',
    '-1',
    '-c:a',
    plan.copy ? 'copy' : t.codec,
    ...(plan.kbps && !plan.copy ? ['-b:a', `${plan.kbps}k`] : []),
    ...(plan.copy ? [] : t.args ?? []),
    ...(t.mux ? ['-f', t.mux] : []),
    outPath
  ])
}

/** Nama file aman dari judul. */
export function safeName(title: string): string {
  const cleaned = title
    .normalize('NFKC')
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
  return clip(cleaned || 'media', 80)
}

// ---------------------------------------------------------------------------
// Pesan error
// ---------------------------------------------------------------------------

const firstErrorLine = (stderr: string): string => {
  const line = stderr.split('\n').find((l) => /^\s*ERROR:/i.test(l)) ?? stderr.trim().split('\n')[0] ?? ''
  // pesan ffmpeg: "ffmpeg: error: ..." → buang prefiks yang berulang
  return clip(line.replace(/^\s*ERROR:\s*/i, '').replace(/^ffmpeg:\s*/i, '').replace(/\s*\((?:caused by|requires|install).*$/i, '').trim(), 240)
}

/** Terjemahkan kegagalan yt-dlp/ffmpeg menjadi pesan singkat yang bisa ditindaklanjuti. */
export function friendlyError(err: unknown): string {
  if (!(err instanceof ToolError)) {
    if ((err as NodeJS.ErrnoException)?.code === 'ENOENT') {
      return 'yt-dlp atau FFmpeg tidak ditemukan di server. Pasang yt-dlp (https://github.com/yt-dlp/yt-dlp) dan FFmpeg, atau set environment YTDLP_PATH / FFMPEG_PATH.'
    }
    return clip((err as Error)?.message ?? String(err), 300)
  }
  const raw = `${err.message}\n${err.stderr}`.toLowerCase()
  if (/not a bot|sign in to confirm|login required/.test(raw)) {
    const via = ACTIVE_PROXY ? ` (sudah lewat proxy ${redactProxy(ACTIVE_PROXY)}, tetapi YouTube tetap menolak)` : ''
    return (
      `YouTube meminta login dari server ini (bot check)${via}. ` +
      `IP server datacenter hampir selalu diblokir YouTube. ` +
      `Solusi: ekspor cookies akun YouTube ke file Netscape, lalu set YTDLP_COOKIES=/path/cookies.txt di .env dan restart bot. ` +
      `Lihat panduan di docs/ytdl-cookies.md.`
    )
  }
  if (/cookies/.test(raw) && COOKIES) return 'Cookies yt-dlp (YTDLP_COOKIES) tidak valid atau sudah kedaluwarsa.'
  if (/private video|video is private|members-only|join this channel/.test(raw)) return 'Video ini bersifat privat / khusus member.'
  if (/age.?restricted|inappropriate for some users/.test(raw)) return 'Video dibatasi usia dan tidak bisa diunduh tanpa login.'
  if (/429|too many requests|rate.?limit/.test(raw)) return 'YouTube membatasi permintaan dari server (rate limit). Coba lagi beberapa menit.'
  // pola pesan status siaran yt-dlp; jangan pakai kata "live" saja karena bisa ikut judul video
  if (/stream is offline|live event|is currently not live|not currently live|premieres? in|has not started|post.?live/.test(raw)) {
    return 'Video ini siaran langsung/pra-rilis dan belum bisa diunduh.'
  }
  if (/requested format is not available/.test(raw)) return 'Format yang dipilih sudah tidak tersedia di YouTube. Coba lagi.'
  if (/video unavailable|not available|has been removed|no longer available|does not exist|couldn.t find/.test(raw)) return 'Video tidak tersedia (dihapus, diblokir, atau tautan salah).'
  if (/unsupported url|unable to extract|not a valid url|is not a valid/.test(raw)) return 'Link tidak dikenali sebagai video YouTube.'
  if (/timed out|timeout|unable to download|connection|network|getaddrinfo|ssl|reset by peer/.test(raw)) return 'Gagal terhubung ke server media (jaringan/timeout). Coba lagi.'
  if (/ffmpeg/.test(raw)) return `FFmpeg gagal: ${firstErrorLine(err.stderr) || err.message}`
  const detail = firstErrorLine(err.stderr)
  return `Gagal mengunduh: ${detail || err.message}`
}

// ---------------------------------------------------------------------------
// Pengiriman
// ---------------------------------------------------------------------------

interface Status {
  msg: WAMessage
  text: string
}

async function updateStatus(sock: Ctx['sock'], chat: string, status: Status | undefined, text: string): Promise<void> {
  // teks kosong = belum ada progres; jangan hapus status yang sudah tampil
  if (!status || !text || status.text === text) return
  status.text = text
  await sock.sendMessage(chat, { text, edit: status.msg.key }).catch(() => undefined)
}

/** Teks progres unduhan terakhir; ditempel ke baris judul dari caller. */
function progressTicker(caption: () => string): { update: (p: Progress) => void; text: () => string } {
  let current = ''
  return {
    update: (p) => {
      current =
        `⬇️ ${p.percent || '0%'}${p.speed ? ` · ${p.speed}` : ''}${p.eta ? ` · ETA ${p.eta}` : ''}\n${caption()}`
    },
    text: () => current
  }
}

const G = globalThis as typeof globalThis & { __yhYtActive?: number }

function acquire(): boolean {
  const n = G.__yhYtActive ?? 0
  if (n >= MAX_CONCURRENT) return false
  G.__yhYtActive = n + 1
  return true
}

function release(): void {
  G.__yhYtActive = Math.max(0, (G.__yhYtActive ?? 1) - 1)
}

// ---------------------------------------------------------------------------
// Bantuan
// ---------------------------------------------------------------------------

const OPTIONS_HELP = [
  'Resolusi (.ytdl/.ytv): 144 240 360 480 720 1080 1440 2160 4320, atau 2k/4k/8k dan best. Default 720.',
  `Format audio (.yts): ${Object.keys(AUDIO_FORMATS).join(', ')}. Default mp3.`,
  'Kualitas audio (.yts): low 64k · medium 128k · high 192k · best 320k, atau 32k–320k. Default 128k.',
  'm4a/opus/ogg/webm tanpa kualitas disalin dari sumber YouTube tanpa re-encode.',
  'Lossless (wav, flac, alac, aiff, caf, wv, tta) dan amr tidak punya pilihan kualitas.',
  'Tulis "list" setelah link untuk melihat kualitas yang tersedia di video itu.',
  `Video/audio ≤ ${formatBytes(MAX_INLINE_BYTES)} dikirim sebagai pesan media, di atas itu sebagai dokumen (maks ${formatBytes(MAX_RESULT_BYTES)}).`,
  'Video selalu MP4 H.264 (+AAC) supaya bisa diputar di WhatsApp; sumber VP9/AV1/Opus di-encode ulang.',
  'Butuh yt-dlp + FFmpeg di server (environment YTDLP_PATH, FFMPEG_PATH, YTDLP_COOKIES wajib untuk YouTube dari IP datacenter, YTDLP_PROXY opsional).',
  'YouTube dari server datacenter biasanya butuh cookies akun. Panduan: docs/ytdl-cookies.md.'
]

function usage(prefix: string, command: string): string {
  const head =
    command === 'yts'
      ? `🎵 *YTS — hanya suara*\nPakai: ${prefix}yts <link> [format] [kualitas]\nContoh: ${prefix}yts <link> · ${prefix}yts <link> m4a · ${prefix}yts <link> mp3 320k · ${prefix}yts <link> flac`
      : command === 'ytv'
        ? `🎞 *YTV — video tanpa suara*\nPakai: ${prefix}ytv <link> [resolusi]\nContoh: ${prefix}ytv <link> · ${prefix}ytv <link> 1080 · ${prefix}ytv <link> 4k`
        : `🎬 *YTDL — video + suara*\nPakai: ${prefix}ytdl <link> [resolusi]\nContoh: ${prefix}ytdl <link> · ${prefix}ytdl <link> 1080 · ${prefix}ytdl <link> 720`
  return `${head}\nDaftar kualitas: ${prefix}${command} <link> list\n\n${OPTIONS_HELP.join('\n')}`
}

// ---------------------------------------------------------------------------
// Command
// ---------------------------------------------------------------------------

type Mode = 'video' | 'audio' | 'novideo'

async function execute(ctx: Ctx, mode: Mode): Promise<void> {
  const parsed = splitInput(ctx.text)
  if (!parsed) return void (await ctx.m.reply(usage(ctx.prefix, ctx.command)))
  await runJob(ctx, mode, parsed.url, parsed.rest)
}

async function runJob(ctx: Ctx, mode: Mode, url: string, rest: string[]): Promise<void> {
  const { sock, rt, m, prefix, command } = ctx

  // --- pilihan dari token setelah link ---
  let listOnly = false
  let height: number | null = DEFAULT_HEIGHT
  let audioFmt: AudioFormat = AUDIO_FORMATS.mp3!
  let kbps: number | null = null
  for (const raw of rest) {
    const token = raw.toLowerCase()
    if (token === 'list' || token === 'formats' || token === 'kualitas') {
      listOnly = true
      continue
    }
    if (mode === 'audio') {
      const fmt = resolveAudioFormat(token)
      if (fmt) {
        audioFmt = fmt
        continue
      }
      const q = resolveQuality(token)
      if (q) {
        kbps = q
        continue
      }
      return void (await m.reply(
        `⚠️ Format/kualitas tidak dikenal: ${raw}\n\nFormat: ${Object.keys(AUDIO_FORMATS).join(', ')}\nKualitas: low medium high best atau ${MIN_KBPS}k–${MAX_KBPS}k`
      ))
    }
    const h = resolveHeight(token)
    if (!h) {
      return void (await m.reply(`⚠️ Resolusi tidak dikenal: ${raw}\nPilihan: ${HEIGHT_LIST}, 2k/4k/8k, atau best. Default ${DEFAULT_HEIGHT}.`))
    }
    height = h.kind === 'best' ? null : h.height
  }
  if (mode === 'audio' && audioFmt.noQuality && kbps !== null) {
    return void (await m.reply(`⚠️ ${audioFmt.label} tidak punya pilihan kualitas. Hapus bitratenya.`))
  }
  if (!acquire()) {
    return void (await m.reply(`⏳ Masih ada ${MAX_CONCURRENT} unduhan yang berjalan. Coba lagi sebentar lagi.`))
  }

  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'yh-ytdl-'))
  let status: Status | undefined
  let poll: ReturnType<typeof setInterval> | undefined
  try {
    const first = await m.reply('🔍 Mengambil info video...')
    if (first) status = { msg: first, text: '🔍 Mengambil info video...' }
    const info = await fetchInfo(url)
    const problem = inspectInfo(info)
    if (problem) throw new Error(problem)

    if (listOnly) {
      const body = mode === 'audio' ? audioListText(info, prefix) : videoListText(info, prefix)
      if (status) await updateStatus(sock, m.chat, status, body)
      else await m.reply(body)
      return
    }

    const duration = info.duration ?? 0
    const title = info.title || 'media'
    let file = ''
    let size = 0
    let caption: string
    let send: Parameters<Ctx['m']['send']>[0]
    let fileName = ''

    if (mode === 'audio') {
      const { plan, error } = planAudio(info.formats ?? [], { target: audioFmt, kbps, duration })
      if (!plan) throw new Error(error)
      await updateStatus(sock, m.chat, status, `⬇️ Mengunduh audio...\n🎵 ${clip(title, 60)}`)
      const onProgress = progressTicker(() => `🎵 ${clip(title, 60)}`)
      poll = setInterval(() => void updateStatus(sock, m.chat, status, onProgress.text()), PROGRESS_MS)
      const raw = await download(url, plan.source.format_id, dir, onProgress.update)
      if (poll) clearInterval(poll)
      file = path.join(dir, `out.${plan.target.ext}`)
      await updateStatus(sock, m.chat, status, `🔧 Mengubah ke ${plan.target.label}...\n🎵 ${clip(title, 60)}`)
      await convertAudio(raw, file, plan)
      size = (await fs.stat(file)).size
      if (!size) throw new Error('Hasil konversi kosong.')
      if (size > MAX_RESULT_BYTES) throw new Error(`Hasil ${formatBytes(size)} melebihi batas ${formatBytes(MAX_RESULT_BYTES)}. Pilih kualitas lebih rendah atau format lossy.`)
      caption = `🎵 *${clip(title, 80)}*\n${headerLine(info)} • ${plan.target.label}${plan.quality ? ` • ${plan.quality}` : ''} • ${formatBytes(size)}\n🔗 ${shortLink(info)}`
      fileName = `${safeName(title)}.${plan.target.ext}`
      const inline = plan.target.playable && size <= MAX_INLINE_BYTES
      send = inline
        ? { audio: { url: file }, mimetype: plan.target.mime, ptt: false }
        : { document: { url: file }, mimetype: plan.target.mime, fileName, caption }
    } else {
      const withAudio = mode === 'video'
      const { plan, error } = pickVideo(info.formats ?? [], { height, withAudio, duration })
      if (!plan) throw new Error(error)
      const v = plan.video
      const fps = (v.fps ?? 0) >= 50 ? `${v.fps}fps` : ''
      const label = `${frameHeight(v)}p${fps}`
      await updateStatus(sock, m.chat, status, `⬇️ Mengunduh ${label}...\n🎬 ${clip(title, 60)}`)
      const onProgress = progressTicker(() => `🎬 ${clip(title, 60)}`)
      poll = setInterval(() => void updateStatus(sock, m.chat, status, onProgress.text()), PROGRESS_MS)
      const raw = await download(url, videoSpec(plan), dir, onProgress.update)
      if (poll) clearInterval(poll)
      if (plan.transcodeVideo) {
        await updateStatus(sock, m.chat, status, `🔧 Sumber ${videoCodecLabel(v)} — meng-encode ke H.264 (agak lama)...\n🎬 ${clip(title, 60)}`)
      }
      file = path.join(dir, 'out.mp4')
      await normalizeVideo(raw, file, plan, withAudio)
      size = (await fs.stat(file)).size
      if (!size) throw new Error('Hasil video kosong.')
      if (size > MAX_RESULT_BYTES) throw new Error(`Hasil ${formatBytes(size)} melebihi batas ${formatBytes(MAX_RESULT_BYTES)}. Pilih resolusi lebih rendah.`)
      const note = height !== null && frameHeight(v) < height ? `\n_Resolusi ${height}p tidak tersedia/terlalu besar, dipakai ${frameHeight(v)}p._` : ''
      caption = `🎬 *${clip(title, 80)}*\n${headerLine(info)} • ${label} • ${formatBytes(size)}${withAudio ? '' : ' • tanpa suara'}\n🔗 ${shortLink(info)}${note}`
      fileName = `${safeName(title)}.mp4`
      send = size <= MAX_INLINE_BYTES
        ? { video: { url: file }, mimetype: 'video/mp4', caption }
        : { document: { url: file }, mimetype: 'video/mp4', fileName, caption }
    }

    await m.send(send)
    await updateStatus(sock, m.chat, status, `✅ Selesai • ${formatBytes(size)}`)
  } catch (err) {
    rt.logger.error({ err }, `ytdl (${mode}) gagal`)
    const text = `❌ ${friendlyError(err)}`
    if (status) await updateStatus(sock, m.chat, status, text)
    else await m.reply(text)
  } finally {
    if (poll) clearInterval(poll)
    release()
    await fs.rm(dir, { recursive: true, force: true }).catch(() => undefined)
  }
}

const cooldown = 20_000

const ytdl: Command = {
  name: 'ytdl',
  aliases: ['ytdown', 'youtubedl'],
  description: 'Download video YouTube lengkap dengan suara (pilih resolusi)',
  usage: 'ytdl <link> [resolusi|list]',
  cooldown,
  details: ['Video + suara, MP4 H.264/AAC. Resolusi 144–4320p, 2k/4k/8k, best (default 720).', ...OPTIONS_HELP],
  run: (ctx) => execute(ctx, 'video')
}

const yts: Command = {
  name: 'yts',
  aliases: ['ytaudio', 'ytmp3'],
  description: 'Download suara YouTube saja (pilih format & kualitas)',
  usage: 'yts <link> [format] [kualitas|list]',
  cooldown,
  details: [
    'Hanya suara. Format bebas: mp3, m4a, aac, opus, ogg, webm, wav, flac, alac, aiff, wma, ac3, eac3, mka, caf, dts, amr, wv, tta.',
    'Kualitas: low 64k · medium 128k · high 192k · best 320k, atau 32k–320k.',
    ...OPTIONS_HELP
  ],
  run: (ctx) => execute(ctx, 'audio')
}

const ytv: Command = {
  name: 'ytv',
  aliases: ['ytvideo'],
  description: 'Download video YouTube tanpa suara (pilih resolusi)',
  usage: 'ytv <link> [resolusi|list]',
  cooldown,
  details: ['Video tanpa suara, MP4 H.264. Resolusi 144–4320p, 2k/4k/8k, best (default 720).', ...OPTIONS_HELP],
  run: (ctx) => execute(ctx, 'novideo')
}

export default definePlugin({ commands: [ytdl, yts, ytv] })

/** Diekspor untuk pengujian lokal (bukan bagian dari API plugin). */
export const __test = {
  splitInput,
  parseYoutubeUrl,
  resolveHeight,
  resolveAudioFormat,
  resolveQuality,
  pickVideo,
  planAudio,
  videoQualities,
  audioSources,
  estimateBytes,
  inspectInfo,
  friendlyError,
  videoSpec,
  videoListText,
  audioListText,
  safeName,
  clock,
  frameHeight,
  nice,
  HEIGHT_LIST,
  runJob,
  fetchInfo,
  download,
  normalizeVideo,
  convertAudio,
  usage,
  ToolError,
  AUDIO_FORMATS,
  JS_RUNTIME
}
