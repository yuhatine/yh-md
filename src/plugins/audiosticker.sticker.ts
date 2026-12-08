/**
 * Audio Sticker (Static & Animated GIF)
 *
 * Stiker bersuara maks 25 detik (auto-animate video).
 * Diadaptasi untuk Yh-MD (Baileys 7 ESM + plugin-based).
 *
 * Base   : baileys 7.x
 * Author : Nimzz (kode asli)
 * Note   : Tanpa sistem sesi. Sumber audio bisa dari:
 *          - audio di dalam video yang di-reply,
 *          - link CDN audio mentah (mp3/ogg/wav/m4a/...),
 *          - audio yang di-reply (gambar/video + caption command).
 *
 *          Baileys 7 di proyek ini sudah mendukung field
 *          `audioStickerMessage` dan `StickerMessage.audioMessage`
 *          secara native, jadi tidak perlu patch proto manual.
 */

import { randomBytes } from 'node:crypto'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { normalizeMessageContent, prepareWAMessageMedia, type proto, type WASocket } from 'baileys'
import { definePlugin, type Command } from '../core/plugin.js'
import { detectMediaInfo, downloadBuffer, EMPTY_MEDIA, quotedAsWAMessage } from '../core/media.js'
import {
  buildStickerWithExif,
  execFfmpeg,
  injectExifRiffFallback,
  isWebpAnimated,
  MAX_STICKER_SECONDS
} from '../core/sticker.js'

const MAX_DURATION = MAX_STICKER_SECONDS
const MAX_AUDIO_BYTES = 25 * 1024 * 1024


/** Ambil URL pertama dari teks command. */
function firstUrl(text: string): string | null {
  const match = text.match(/https?:\/\/\S+/i)
  return match ? match[0].replace(/[),.]+$/, '') : null
}

/** Unduh audio mentah dari URL (CDN sendiri / myinstants / dsb). */
async function fetchAudioBuffer(url: string): Promise<{ buffer: Buffer; mime: string }> {
  const res = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(30_000) })
  if (!res.ok) throw new Error(`HTTP ${res.status} saat mengunduh audio.`)
  const len = Number(res.headers.get('content-length') ?? 0)
  if (len > MAX_AUDIO_BYTES) throw new Error('File audio terlalu besar (maks 25 MB).')
  const buffer = Buffer.from(await res.arrayBuffer())
  if (!buffer.length) throw new Error('File audio kosong.')
  if (buffer.length > MAX_AUDIO_BYTES) throw new Error('File audio terlalu besar (maks 25 MB).')
  return { buffer, mime: res.headers.get('content-type') ?? '' }
}

function audioExt(mime: string, url: string): string {
  const m = mime.toLowerCase()
  if (/ogg|opus/.test(m)) return 'ogg'
  if (/mp4|m4a|aac/.test(m)) return 'm4a'
  if (/wav/.test(m)) return 'wav'
  if (/mpeg|mp3/.test(m)) return 'mp3'
  const ext = /\.([a-z0-9]{2,5})(?:[?#]|$)/i.exec(url)?.[1]?.toLowerCase()
  return ext && ['mp3', 'ogg', 'opus', 'm4a', 'wav', 'mp4', 'webm', 'aac', 'flac'].includes(ext) ? ext : 'mp3'
}




// ---------------------------------------------------------------------------
// Audio → voice note Ogg/Opus
// ---------------------------------------------------------------------------

function parseFfmpegDuration(stderrText: string): number {
  const matches = [...String(stderrText || '').matchAll(/time=(\d+):(\d+):(\d+(?:\.\d+)?)/g)]
  if (!matches.length) return 0
  const last = matches[matches.length - 1]!
  const sec = Number(last[1]) * 3600 + Number(last[2]) * 60 + Number(last[3])
  return Number.isFinite(sec) ? sec : 0
}

function generateWaveform(seedBuf: Buffer, length = 64): Buffer {
  const wf = Buffer.alloc(length)
  for (let i = 0; i < length; i++) {
    const b = seedBuf.length ? seedBuf[(i * 19 + 7) % seedBuf.length]! : i * 11
    wf[i] = 18 + (b % 76)
  }
  return wf
}

async function convertToOggOpus(buffer: Buffer, ext = 'mp3'): Promise<{ oggBuffer: Buffer; realSeconds: number }> {
  const tmpId = randomBytes(6).toString('hex')
  const inPath = path.join(os.tmpdir(), `ptt_in_${tmpId}.${ext}`)
  const outPath = path.join(os.tmpdir(), `ptt_out_${tmpId}.ogg`)
  try {
    await fs.writeFile(inPath, buffer)
    const { stderr } = await execFfmpeg([
      '-y',
      '-i', inPath,
      '-vn',
      '-map', '0:a:0',
      '-t', String(MAX_DURATION),
      '-af', 'aresample=48000:async=1:first_pts=0',
      '-c:a', 'libopus',
      '-b:a', '48k',
      '-vbr', 'on',
      '-compression_level', '10',
      '-ac', '1',
      '-ar', '48000',
      '-application', 'audio',
      '-avoid_negative_ts', 'make_zero',
      '-f', 'ogg',
      outPath
    ])
    const oggBuffer = await fs.readFile(outPath)
    if (!oggBuffer || oggBuffer.length < 200) throw new Error('Jalur audio kosong atau terlalu pendek.')
    return { oggBuffer, realSeconds: parseFfmpegDuration(stderr) }
  } finally {
    await fs.unlink(inPath).catch(() => {})
    await fs.unlink(outPath).catch(() => {})
  }
}

async function buildAudioMessageFromBuffer(
  sock: WASocket,
  buffer: Buffer,
  ext: string,
  fallbackSeconds = 0
): Promise<proto.Message.IAudioMessage> {
  const { oggBuffer, realSeconds } = await convertToOggOpus(buffer, ext)

  const { audioMessage } = await prepareWAMessageMedia(
    { audio: oggBuffer, mimetype: 'audio/ogg; codecs=opus', ptt: true },
    { upload: sock.waUploadToServer }
  )
  if (!audioMessage) throw new Error('Gagal menyiapkan pesan audio.')

  const chosenSec = realSeconds > 0 ? realSeconds : fallbackSeconds > 0 ? fallbackSeconds : 5
  audioMessage.seconds = Math.max(1, Math.min(MAX_DURATION, Math.round(chosenSec)))
  audioMessage.ptt = true
  audioMessage.mimetype = 'audio/ogg; codecs=opus'
  if (!audioMessage.waveform || !audioMessage.waveform.length) {
    audioMessage.waveform = generateWaveform(oggBuffer)
  }
  return audioMessage
}

/**
 * Kirim stiker + audio dalam satu pesan.
 * Struktur proto: Message.audioStickerMessage (FutureProofMessage) → stickerMessage.audioMessage.
 * Field ini sudah tersedia native di proto Baileys 7 yang dipakai Yh-MD.
 */
async function sendCombinedAudioSticker(
  sock: WASocket,
  chat: string,
  stickerBuffer: Buffer,
  isAnimated: boolean,
  audioMsg: proto.Message.IAudioMessage
): Promise<void> {
  const prepared = await prepareWAMessageMedia(
    { sticker: stickerBuffer, isAnimated },
    { upload: sock.waUploadToServer }
  )
  const sticker = prepared.stickerMessage
  if (!sticker) throw new Error('Gagal menyiapkan stiker.')

  sticker.isAnimated = Boolean(isAnimated)
  sticker.audioMessage = audioMsg

  await sock.relayMessage(
    chat,
    {
      messageContextInfo: { messageSecret: randomBytes(32) },
      audioStickerMessage: { message: { stickerMessage: sticker } }
    },
    {}
  )
}

// ---------------------------------------------------------------------------
// Command
// ---------------------------------------------------------------------------

const audiosticker: Command = {
  name: 'audiosticker',
  aliases: ['stikeraudio', 'stickeraudio', 'figurinhasom', 'saudio'],
  description: 'Stiker gambar/GIF bersuara (maks 25 detik)',
  usage: 'audiosticker [link_cdn] [pack|author]',
  async run({ sock, rt, m, text, prefix, command }) {
    const rawText = text.trim()
    const url = firstUrl(rawText)
    const rest = url ? rawText.replace(url, '').trim() : rawText

    const ownInfo = detectMediaInfo(normalizeMessageContent(m.raw.message))
    const quotedInfo = m.quoted ? detectMediaInfo(m.quoted.message) : EMPTY_MEDIA

    const hasOwnVisual = ownInfo.kind === 'video' || ownInfo.kind === 'image' || ownInfo.kind === 'webp'
    const hasQuotedVisual = quotedInfo.kind === 'video' || quotedInfo.kind === 'image' || quotedInfo.kind === 'webp'
    const hasQuotedAudio = quotedInfo.kind === 'audio'

    const visualRaw = hasOwnVisual ? m.raw : hasQuotedVisual ? quotedAsWAMessage(m) : null
    const visualInfo = hasOwnVisual ? ownInfo : quotedInfo

    if (!visualRaw) {
      return void (await m.reply(
        `✦ *AUDIO STICKER* ✦\n\n` +
          `• *Video bersuara* → reply video dengan \`${prefix}${command}\`\n` +
          `• *Video/gambar tanpa suara* → reply dengan \`${prefix}${command} <link_cdn>\`\n` +
          `• *Audio terpisah* → reply audio itu dengan gambar/video + caption \`${prefix}${command}\`\n` +
          `• *Custom pack* → \`${prefix}${command} <link_cdn> Pack|Author\`\n\n` +
          `_Link CDN harus mengembalikan file audio mentah (mp3/ogg/wav/m4a)._`
      ))
    }

    const [customPack, customAuth] = rest.includes('|')
      ? rest.split('|').map((s) => s.trim())
      : [rest, '']
    const packname = customPack || rt.config.bot.name
    const author = customAuth || m.pushName || rt.config.bot.name

    await m.react('⏳').catch(() => undefined)

    try {
      const isVideo = visualInfo.kind === 'video'
      if (isVideo && visualInfo.seconds > MAX_DURATION) {
        await m.react('❌').catch(() => undefined)
        return void (await m.reply(`⚠️ Durasi video maksimal *${MAX_DURATION} detik* untuk dijadikan Audio Sticker.`))
      }

      const visualData = await downloadBuffer(sock, visualRaw, visualInfo)
      if (!visualData?.length) throw new Error('Gagal mengunduh media foto/video.')

      const stickerBuffer = await buildStickerWithExif(visualData, visualInfo.kind, packname, author, visualInfo.seconds)
      const isAnimated = isVideo || isWebpAnimated(stickerBuffer)

      let audioMsg: proto.Message.IAudioMessage | null = null

      if (url) {
        const { buffer, mime } = await fetchAudioBuffer(url)
        audioMsg = await buildAudioMessageFromBuffer(sock, buffer, audioExt(mime, url), 0)
      } else if (hasQuotedAudio && m.quoted) {
        const audioBuf = await downloadBuffer(sock, quotedAsWAMessage(m), quotedInfo)
        if (!audioBuf?.length) throw new Error('Gagal mengunduh audio yang di-reply.')
        const ext = /ogg|opus/i.test(quotedInfo.mime) ? 'ogg' : /mp4|m4a|aac/i.test(quotedInfo.mime) ? 'm4a' : 'mp3'
        audioMsg = await buildAudioMessageFromBuffer(sock, audioBuf, ext, quotedInfo.seconds)
      } else if (isVideo) {
        try {
          audioMsg = await buildAudioMessageFromBuffer(sock, visualData, 'mp4', visualInfo.seconds)
        } catch {
          await m.react('❌').catch(() => undefined)
          return void (await m.reply(
            `⚠️ Video ini tidak punya audio.\nKirim link audio mentah: \`${prefix}${command} <link_cdn>\``
          ))
        }
      }

      if (!audioMsg) {
        await m.react('❌').catch(() => undefined)
        return void (await m.reply(
          `⚠️ Tidak ada sumber audio.\n` +
            `Reply media ini dengan \`${prefix}${command} <link_cdn>\`, atau reply sebuah audio dengan media + caption \`${prefix}${command}\`.`
        ))
      }

      await sendCombinedAudioSticker(sock, m.chat, stickerBuffer, isAnimated, audioMsg)
      await m.react('✅').catch(() => undefined)
    } catch (err) {
      rt.logger.error({ err }, 'Audio sticker gagal')
      await m.react('❌').catch(() => undefined)
      await m.reply(`❌ Gagal memproses media: ${(err as Error)?.message ?? String(err)}`)
    }
  }
}

export default definePlugin({ commands: [audiosticker] })

/** Diekspor untuk pengujian lokal (bukan bagian dari API plugin). */
export const __test = {
  detectMediaInfo,
  buildStickerWithExif,
  convertToOggOpus,
  injectExifRiffFallback,
  isWebpAnimated,
  fetchAudioBuffer,
  firstUrl
}
