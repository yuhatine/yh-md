/**
 * Name : Text to Speech
 * Usage : .tts <teks> [model]
 *         .tts models [halaman]
 * Alias : .texttospeech .ttsai
 */

import { DeepgramClient, SpeakV1Model } from '@deepgram/sdk'
import { definePlugin, type Ctx } from '../core/plugin.js'

const DEFAULT_MODEL = 'aura-2-thalia-en'
const MAX_CHARS = 2000
const PAGE_SIZE = 25
const MODELS: string[] = [...new Set(Object.values(SpeakV1Model) as string[])].sort()

const apiKey = (): string => process.env.DEEPGRAM_API_KEY?.trim() ?? ''

/** Cocokkan id model (case-insensitive) dengan daftar model Deepgram. */
export function resolveModel(input: string): string | null {
  const q = input.trim().toLowerCase()
  return MODELS.find((x) => x === q) ?? null
}

/** Halaman daftar model untuk `.tts models`. */
export function modelPage(page = 1): { text: string; page: number; pages: number; total: number } {
  const pages = Math.max(1, Math.ceil(MODELS.length / PAGE_SIZE))
  const p = Math.min(Math.max(1, Math.trunc(page) || 1), pages)
  const slice = MODELS.slice((p - 1) * PAGE_SIZE, p * PAGE_SIZE)
  const lines = slice.map((name, i) => `${(p - 1) * PAGE_SIZE + i + 1}. ${name}${name === DEFAULT_MODEL ? ' ⭐' : ''}`)

  return {
    text:
      `🎙️ *DAFTAR MODEL TTS* • ${MODELS.length} model\n\n` +
      `${lines.join('\n')}\n\n` +
      `📄 Halaman ${p}/${pages}` +
      (p < pages ? ` → .tts models ${p + 1}` : '') +
      `\n⭐ model default: ${DEFAULT_MODEL}`,
    page: p,
    pages,
    total: MODELS.length
  }
}

/** Ubah teks jadi audio MP3 lewat Deepgram TTS. */
export async function synthesize(text: string, model = DEFAULT_MODEL, key = apiKey()): Promise<Buffer> {
  if (!key) throw new Error('DEEPGRAM_API_KEY belum diatur di .env')
  const dg = new DeepgramClient({ apiKey: key })
  const res = await dg.speak.v1.audio.generate({ text, model, encoding: 'mp3' })
  return Buffer.from(await res.arrayBuffer())
}

const usage = (): string =>
  `🎙️ *TEXT TO SPEECH*\n\n` +
  `• .tts <teks> → audio suara default\n` +
  `• .tts <teks> <model> → pilih suara\n` +
  `• .tts models [halaman] → daftar model\n\n` +
  `Contoh: .tts Halo semuanya aura-2-thalia-en`

export const __test = { synthesize, apiKey, resolveModel, modelPage, MODELS }

export default definePlugin({
  commands: [
    {
      name: 'tts',
      aliases: ['texttospeech', 'ttsai'],
      description: 'Ubah teks menjadi audio (Deepgram TTS, bisa pilih model)',
      usage: 'tts <teks> [model] | tts models',
      async run({ m, text }: Ctx) {
        const input = text.trim()
        if (!input) {
          await m.reply(usage())
          return
        }

        const tokens = input.split(/\s+/)
        if (tokens[0]!.toLowerCase() === 'models') {
          await m.reply(modelPage(Number(tokens[1]) || 1).text)
          return
        }

        let model = DEFAULT_MODEL
        let body = input
        const last = tokens.at(-1)!
        if (last.toLowerCase().startsWith('aura')) {
          const found = resolveModel(last)
          if (!found) {
            await m.reply(`⚠️ Model tidak dikenal: ${last}\nLihat daftar: .tts models`)
            return
          }
          model = found
          body = tokens.slice(0, -1).join(' ')
        }

        if (!body) {
          await m.reply(usage())
          return
        }
        if (body.length > MAX_CHARS) {
          await m.reply(`⚠️ Teks terlalu panjang (maks ${MAX_CHARS} karakter).`)
          return
        }
        if (!apiKey()) {
          await m.reply('⚠️ DEEPGRAM_API_KEY belum diatur di .env')
          return
        }

        await m.react('🎙️')
        try {
          const audio = await synthesize(body, model)
          if (!audio.length) throw new Error('Audio kosong')
          await m.send({ audio, mimetype: 'audio/mpeg', ptt: false })
          await m.react('✅')
        } catch (err) {
          await m.react('❌')
          await m.reply(`❌ Gagal membuat audio:\n${(err as Error).message}`)
        }
      }
    }
  ]
})
