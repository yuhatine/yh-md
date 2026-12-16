/**
 * Name : Al-Quran (Surah)
 * Usage : .surah [cari <kata> | baca <1-114> [ayat|all] [audio] | audio <1-114>]
 * API : https://api.jaky.dev/v1/islami/quran
 * Key : api.jakyKey di yhmd.config.ts (dari environment JAKY_API_KEY) atau env JAKY_API_KEY
 */

import { definePlugin, type Command } from '../core/plugin.js'

const API_BASE = 'https://api.jaky.dev/v1/islami/quran'
const API_TIMEOUT_MS = 20_000
const AUDIO_TIMEOUT_MS = 120_000
const MAX_AUDIO_BYTES = 16 * 1024 * 1024
const AYAT_PER_READ = 5
const MAX_READ_MESSAGES = 6
const CHUNK_CHARS = 3200
const MAX_SEARCH_ROWS = 15
const MIN_SURAH = 1
const MAX_SURAH = 114

export interface SurahSummary {
  number: number
  name: string
  nameLatin: string
  numberOfAyahs: number
  revelationType: string
  meaning: string
  audioFull?: string
}

export interface Ayah {
  number: number
  arabic: string
  latin: string
  translation: string
  audio?: Record<string, string>
}

export interface SurahDetail extends SurahSummary {
  description?: string
  ayahs: Ayah[]
}

interface ListResponse {
  status?: boolean
  total?: number
  result?: SurahSummary[]
  msg?: string
}

interface SurahResponse {
  status?: boolean
  result?: SurahDetail
  msg?: string
}

/** Key dari config yhmd.config.ts, fallback ke environment (berguna saat hot reload/probe). */
export function resolveKey(configKey?: string): string {
  return configKey?.trim() || process.env.JAKY_API_KEY?.trim() || ''
}

export function isValidSurah(n: number): boolean {
  return Number.isInteger(n) && n >= MIN_SURAH && n <= MAX_SURAH
}

async function request<T extends { status?: boolean; msg?: string }>(
  params: Record<string, string>,
  key: string,
  fetchFn: typeof fetch
): Promise<T> {
  if (!key) throw new Error('API key surah belum diset. Isi JAKY_API_KEY di .env (dibaca lewat api.jakyKey di yhmd.config.ts).')
  const qs = new URLSearchParams(params).toString()
  const url = qs ? `${API_BASE}?${qs}` : API_BASE

  let res: Response
  try {
    res = await fetchFn(url, { headers: { 'x-jaky-key': key, accept: 'application/json' }, signal: AbortSignal.timeout(API_TIMEOUT_MS) })
  } catch (err) {
    const name = (err as Error)?.name
    throw new Error(name === 'TimeoutError' || name === 'AbortError' ? 'API surah tidak merespons (timeout).' : 'Tidak bisa terhubung ke API surah.')
  }

  const data = (await res.json().catch(() => null)) as T | null
  if (!data) throw new Error(`Respons API tidak valid (HTTP ${res.status}).`)
  if (data.status === false) throw new Error(data.msg ?? `HTTP ${res.status}`)
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  return data
}

export async function fetchSurahList(key: string, fetchFn: typeof fetch = fetch): Promise<SurahSummary[]> {
  const data = await request<ListResponse>({}, key, fetchFn)
  return data.result ?? []
}

export async function searchSurah(query: string, key: string, fetchFn: typeof fetch = fetch): Promise<{ total: number; list: SurahSummary[] }> {
  const data = await request<ListResponse>({ query }, key, fetchFn)
  return { total: data.total ?? data.result?.length ?? 0, list: data.result ?? [] }
}

export async function fetchSurah(n: number, key: string, fetchFn: typeof fetch = fetch): Promise<SurahDetail> {
  if (!isValidSurah(n)) throw new Error(`Nomor surah harus ${MIN_SURAH}-${MAX_SURAH}.`)
  const data = await request<SurahResponse>({ surah: String(n) }, key, fetchFn)
  if (!data.result) throw new Error('Surah tidak ditemukan.')
  return data.result
}

export function formatList(list: SurahSummary[]): string {
  const rows = list.map((s) => `${s.number}. ${s.nameLatin}`)
  const width = Math.max(...rows.map((r) => r.length)) + 3
  const lines: string[] = []
  for (let i = 0; i < rows.length; i += 2) {
    lines.push((rows[i]!.padEnd(width) + (rows[i + 1] ?? '')).trimEnd())
  }
  return (
    `📚 *DAFTAR SURAH* (${list.length})\n\n${lines.join('\n')}\n\n` +
    `_Baca: \`.surah baca 1\` • Cari: \`.surah cari Yasin\`_`
  )
}

export function formatSearch(query: string, total: number, list: SurahSummary[]): string {
  if (!list.length) return `🔎 Tidak ada surah yang cocok dengan "${query}".`
  const rows = list.slice(0, MAX_SEARCH_ROWS).map(
    (s) => `${s.number}. *${s.nameLatin}* (${s.meaning}) • ${s.numberOfAyahs} ayat • ${s.revelationType}`
  )
  const more = total > rows.length ? `\n_… menampilkan ${rows.length} dari ${total} hasil_` : ''
  return `🔎 *HASIL CARI* "${query}" (${total})\n\n${rows.join('\n')}${more}\n\n_Baca: \`.surah baca <nomor>\`_`
}

function renderAyah(a: Ayah): string {
  return `${a.number}. ${a.arabic}\n   ${a.latin.trim()}\n   ${a.translation.trim()}`
}

/**
 * Susun pesan baca: header + ayat (5 ayat default, `all` = semua),
 * dipecah per ~3200 karakter dan maksimal MAX_READ_MESSAGES pesan.
 */
export function buildReadMessages(
  s: SurahDetail,
  start = 1,
  all = false
): { messages: string[]; lastAyah: number; truncated: boolean } {
  const ayahs = s.ayahs.filter((a) => a.number >= start)
  if (!ayahs.length) {
    return { messages: [`📖 *${s.nameLatin}* hanya punya ${s.numberOfAyahs} ayat (mulai dari ayat ${start} tidak ada).`], lastAyah: s.numberOfAyahs, truncated: false }
  }

  const selected = all ? ayahs : ayahs.slice(0, AYAT_PER_READ)
  const header = `📖 *SURAH ${s.number} • ${s.nameLatin.toUpperCase()}*\n> ${s.name} • ${s.numberOfAyahs} ayat • ${s.revelationType} • arti: ${s.meaning}`

  const messages: string[] = []
  let buf = header
  let lastAyah = start - 1
  let truncated = false

  for (const a of selected) {
    const block = renderAyah(a)
    const candidate = buf ? `${buf}\n\n${block}` : block
    if (candidate.length > CHUNK_CHARS && buf) {
      messages.push(buf)
      if (messages.length >= MAX_READ_MESSAGES) {
        truncated = true
        break
      }
      buf = block
    } else {
      buf = candidate
    }
    lastAyah = a.number
  }

  if (!truncated && buf) {
    if (messages.length < MAX_READ_MESSAGES) messages.push(buf)
    else truncated = true
  }

  const hasMore = s.ayahs.some((a) => a.number > lastAyah)
  const footer = [`_ayat ${start}–${lastAyah} dari ${s.numberOfAyahs}${truncated ? ' (dipotong)' : ''}_`]
  if (hasMore) footer.push(`lanjut: \`.surah baca ${s.number} ${lastAyah + 1}\` • semua: \`.surah baca ${s.number} ${lastAyah + 1} all\``)
  footer.push(`audio surah: \`.surah audio ${s.number}\``)
  messages[messages.length - 1] += `\n\n${footer.join('\n')}`

  return { messages, lastAyah, truncated }
}

/** Unduh audio surah; null bila melebihi MAX_AUDIO_BYTES. */
export async function downloadAudio(url: string, fetchFn: typeof fetch = fetch): Promise<Buffer | null> {
  const res = await fetchFn(url, { signal: AbortSignal.timeout(AUDIO_TIMEOUT_MS) })
  if (!res.ok) throw new Error(`Gagal mengunduh audio (HTTP ${res.status}).`)
  const len = Number(res.headers.get('content-length') ?? 0)
  if (len > MAX_AUDIO_BYTES) return null
  const buf = Buffer.from(await res.arrayBuffer())
  return buf.length > MAX_AUDIO_BYTES ? null : buf
}

const stripQuotes = (s: string): string => s.replace(/^["'“”]+|["'“”]+$/g, '').trim()
const isNum = (t?: string): boolean => !!t && /^\d{1,3}$/.test(t)

const USAGE =
  `📖 *SURAH AL-QURAN*\n\n` +
  `• \`.surah\` → daftar 114 surah\n` +
  `• \`.surah cari Yasin\` → cari surah (juga "search"/"find")\n` +
  `• \`.surah baca 1\` → 5 ayat pertama\n` +
  `• \`.surah baca 36 6\` → mulai ayat 6\n` +
  `• \`.surah baca 36 all\` → semua ayat\n` +
  `• \`.surah baca 36 audio\` → teks + audio surah\n` +
  `• \`.surah audio 36\` → audio surah lengkap`

const surah: Command = {
  name: 'surah',
  description: 'Surah Al-Quran: daftar, cari, baca ayat, dan audio',
  usage: 'surah [cari <kata> | baca <1-114> [ayat|all] [audio] | audio <1-114>]',
  cooldown: 10_000,
  details: [
    'Sumber data & audio: API JAKY (api.jaky.dev), key lewat api.jakyKey di yhmd.config.ts (JAKY_API_KEY di .env).',
    'Nomor surah dipetakan 1-114 (1 = Al-Fatihah, 114 = An-Nas).',
    'Audio surah lengkap memakai qari Misyari Rasyid Al-Afasi; ayat punya 6 qari di data API.',
    'Baca default 5 ayat per pesan; "all" mengirim semua ayat mulai nomor yang diberikan.'
  ],
  async run({ rt, m, text }) {
    const key = resolveKey(rt.config.api?.jakyKey)
    const raw = text.trim()
    const tokens = raw.split(/\s+/).filter(Boolean)
    const head = tokens[0]?.toLowerCase() ?? ''

    let mode: 'list' | 'search' | 'read' | 'audio' = 'list'
    let query = ''
    let n = 1
    let start = 1
    let all = false
    let wantAudio = false

    if (head === 'cari' || head === 'search' || head === 'find') {
      mode = 'search'
      query = stripQuotes(tokens.slice(1).join(' '))
      if (!query) return void (await m.reply(`🔎 Pakai: \`.surah cari Yasin\``))
    } else if (head === 'baca' || head === 'read' || head === 'kaji') {
      mode = 'read'
      const rest = tokens.slice(1)
      const numIdx = rest.findIndex(isNum)
      n = numIdx >= 0 ? Number(rest[numIdx]) : 1
      const after = numIdx >= 0 ? rest.slice(numIdx + 1) : rest
      if (after[0]?.toLowerCase() === 'all') all = true
      else if (isNum(after[0])) start = Number(after[0])
      wantAudio = rest.some((t) => t.toLowerCase() === 'audio')
    } else if (head === 'audio') {
      mode = 'audio'
      n = isNum(tokens[1]) ? Number(tokens[1]) : 1
    } else if (isNum(head)) {
      mode = 'read'
      n = Number(head)
    } else if (head) {
      mode = 'search'
      query = stripQuotes(raw)
    }

    if (!isValidSurah(n)) return void (await m.reply(`⚠️ Nomor surah harus ${MIN_SURAH}-${MAX_SURAH}.`))

    await m.react('⏳').catch(() => undefined)
    try {
      if (mode === 'list') {
        const list = await fetchSurahList(key)
        if (!list.length) throw new Error('Daftar surah kosong dari API.')
        await m.reply(formatList(list))
      } else if (mode === 'search') {
        const { total, list } = await searchSurah(query, key)
        await m.reply(formatSearch(query, total, list))
      } else {
        const detail = await fetchSurah(n, key)
        if (mode === 'read') {
          const { messages } = buildReadMessages(detail, start, all)
          for (const msg of messages) await m.reply(msg)
        }
        if (mode === 'audio' || wantAudio) {
          if (!detail.audioFull) throw new Error('Audio surah tidak tersedia.')
          const audio = await downloadAudio(detail.audioFull)
          if (!audio) {
            await m.reply(`🎧 Audio surah ${detail.nameLatin} terlalu besar (>${Math.round(MAX_AUDIO_BYTES / 1024 / 1024)} MB): ${detail.audioFull}`)
          } else {
            await m.send({ audio, mimetype: 'audio/mpeg', fileName: `${String(detail.number).padStart(3, '0')}-${detail.nameLatin}.mp3` })
          }
        }
      }
      await m.react('✅').catch(() => undefined)
    } catch (err) {
      rt.logger.error({ err }, 'Surah gagal')
      await m.react('❌').catch(() => undefined)
      await m.reply(`❌ Gagal mengambil data surah: ${(err as Error)?.message ?? String(err)}`)
    }
  }
}

export default definePlugin({ commands: [surah] })

/** Diekspor untuk pengujian lokal (bukan bagian dari API plugin). */
export const __test = { request, USAGE, isValidSurah, stripQuotes }
