/**
 * Name : Tema & Wallpaper Grup
 * Usage : .tema <#hex|warna|reset> | reply/kirim foto + .tema | .tema <url foto>
 * Alias : .temagrup .theme .grouptheme
 */

import {
  generateMessageIDV2,
  proto,
  writeRandomPadMax16,
  type WAMessage,
  type WASocket
} from 'baileys'
import { createCipheriv, createHash, createHmac, hkdfSync, randomBytes } from 'node:crypto'
import { existsSync, unlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { detectMediaInfo, downloadBuffer, quotedAsWAMessage, type MediaInfo } from '../core/media.js'
import { definePlugin, type Ctx } from '../core/plugin.js'
import type { Msg } from '../core/serialize.js'

const COLOR_PRESETS: Record<string, string> = {
  pink: 'ff69b4',
  biru: '1e90ff',
  ungu: '9b59b6',
  hitam: '121212',
  hijau: '2ecc71',
  merah: 'e74c3c',
  kuning: 'f1c40f',
  oren: 'e67e22',
  putih: 'f5f6fa'
}

const RESET_WORDS = /^(reset|hapus|clear|limpar)$/i
const WM = '✨ Yh-MD'

type ThemePayload = proto.Message.IChatThemeSetting

interface MediaTarget {
  raw: WAMessage
  info: MediaInfo
}

export interface ThemeChoice {
  payload: ThemePayload
  label: string
}

const normId = (jid?: string | null): string => String(jid || '').split('@')[0].split(':')[0]

/** Parse input teks: kata reset, preset warna, atau kode hex 6 digit. */
export function parseThemeInput(q: string): { reset: true } | { hex: string; argb: number } | null {
  if (RESET_WORDS.test(q)) return { reset: true }
  const preset = COLOR_PRESETS[q.toLowerCase()]
  const hex = preset || (/^#?[0-9a-f]{6}$/i.test(q) ? q.replace('#', '') : null)
  if (!hex) return null
  return { hex: hex.toUpperCase(), argb: (0xff000000 | parseInt(hex, 16)) >>> 0 }
}

/** Ambil media gambar dari pesan quoted dulu, lalu dari pesan itu sendiri. */
function pickMedia(m: Msg): MediaTarget | null {
  if (m.quoted) {
    const info = detectMediaInfo(m.quoted.message)
    if (info.kind === 'image') return { raw: quotedAsWAMessage(m), info }
  }
  const own = detectMediaInfo(m.raw.message)
  if (own.kind === 'image') return { raw: m.raw, info: own }
  return null
}

async function fetchUrlBuffer(url: string): Promise<Buffer> {
  const res = await fetch(url, { signal: AbortSignal.timeout(20_000) })
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  const ctype = res.headers.get('content-type') || ''
  if (!/^image\//i.test(ctype)) throw new Error('URL bukan file gambar')
  return Buffer.from(await res.arrayBuffer())
}

function encryptChatWallpaper(imgBuf: Buffer) {
  const mediaKey = randomBytes(32)
  const expanded = Buffer.from(
    hkdfSync('sha256', mediaKey, Buffer.alloc(32), Buffer.from('WhatsApp Chat Wallpaper Keys'), 112)
  )
  const iv = expanded.subarray(0, 16)
  const cipherKey = expanded.subarray(16, 48)
  const macKey = expanded.subarray(48, 80)

  const cipher = createCipheriv('aes-256-cbc', cipherKey, iv)
  const enc = Buffer.concat([cipher.update(imgBuf), cipher.final()])
  const mac = createHmac('sha256', macKey).update(Buffer.concat([iv, enc])).digest().subarray(0, 10)
  const encFile = Buffer.concat([enc, mac])

  return {
    encFile,
    mediaKey,
    fileSha256: createHash('sha256').update(imgBuf).digest(),
    fileEncSha256: createHash('sha256').update(encFile).digest()
  }
}

async function uploadDirectWallpaperMms(
  sock: WASocket,
  encFile: Buffer,
  fileEncSha256: Buffer
): Promise<string | null> {
  const mediaConn =
    (await sock.refreshMediaConn?.(false).catch(() => null)) ||
    (await sock.refreshMediaConn?.(true).catch(() => null))
  const auth = mediaConn?.auth
  const hosts = mediaConn?.hosts?.length ? mediaConn.hosts : [{ hostname: 'mmg.whatsapp.net' }]
  if (!auth) return null

  const token = fileEncSha256.toString('base64url')

  for (const h of hosts) {
    const url = `https://${h.hostname}/mms/chat-wallpaper-image/${encodeURIComponent(token)}?auth=${encodeURIComponent(auth)}&token=${encodeURIComponent(token)}`
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/octet-stream', Origin: 'https://web.whatsapp.com' },
        body: new Uint8Array(encFile)
      })
      if (!res.ok) continue
      const json = (await res.json().catch(() => null)) as { direct_path?: string; directPath?: string } | null
      const directPath = json?.direct_path || json?.directPath
      if (directPath) return directPath
    } catch {
      // coba host berikutnya
    }
  }

  return null
}

async function uploadWallpaper(sock: WASocket, imgBuf: Buffer) {
  const { encFile, mediaKey, fileSha256, fileEncSha256 } = encryptChatWallpaper(imgBuf)

  const directMmsPath = await uploadDirectWallpaperMms(sock, encFile, fileEncSha256)
  if (directMmsPath) return { directPath: directMmsPath, mediaKey, fileEncSha256, fileSha256 }

  const tmpFile = join(tmpdir(), `wp_${Date.now()}_${randomBytes(4).toString('hex')}.enc`)
  try {
    writeFileSync(tmpFile, encFile)
    const up = await sock.waUploadToServer(tmpFile, {
      fileEncSha256B64: fileEncSha256.toString('base64'),
      mediaType: 'image'
    })
    if (!up?.directPath) throw new Error('Server CDN tidak mengembalikan directPath')
    return { directPath: up.directPath, mediaKey, fileEncSha256, fileSha256 }
  } finally {
    if (existsSync(tmpFile)) unlinkSync(tmpFile)
  }
}

/** Encode payload tema menjadi bytes ChatThemeSetting. */
export function encodeChatTheme(theme: ThemePayload): Uint8Array {
  return proto.Message.ChatThemeSetting.encode(proto.Message.ChatThemeSetting.create(theme)).finish()
}

/** Bungkus tema dalam Message.protocolMessage (type CHAT_THEME_SETTING). */
export function buildThemeMessage(theme: ThemePayload): Uint8Array {
  return proto.Message.encode(
    proto.Message.create({
      protocolMessage: {
        type: proto.Message.ProtocolMessage.Type.CHAT_THEME_SETTING,
        chatThemeSetting: proto.Message.ChatThemeSetting.create(theme)
      }
    })
  ).finish()
}

/** Kirim tema grup sebagai pesan grup terenkripsi (skmsg chat_theme). */
export async function sendTheme(
  sock: WASocket,
  chat: string,
  theme: ThemePayload,
  me: { id?: string | null; lid?: string | null },
  addressingMode?: string | null
): Promise<void> {
  const modo = addressingMode || 'lid'
  const meId = modo === 'lid' && me.lid ? me.lid : me.id
  if (!meId) throw new Error('ID bot tidak diketahui')

  const data = writeRandomPadMax16(buildThemeMessage(theme))
  const { ciphertext } = await sock.signalRepository.encryptGroupMessage({ group: chat, data, meId })

  await sock.sendNode({
    tag: 'message',
    attrs: {
      id: generateMessageIDV2(me.id || meId),
      to: chat,
      type: 'media',
      addressing_mode: modo
    },
    content: [
      {
        tag: 'enc',
        attrs: { v: '2', type: 'skmsg', mediatype: 'chat_theme' },
        content: ciphertext
      }
    ]
  })
}

/** Tentukan payload tema dari teks / media / URL. null = format tidak dikenali. */
export async function resolveTheme(
  sock: WASocket,
  q: string,
  media: MediaTarget | null,
  url?: string
): Promise<ThemeChoice | null> {
  const payload: ThemePayload = { settingTimestampMs: Date.now() }
  const parsed = parseThemeInput(q)

  if (parsed && 'reset' in parsed) {
    payload.clearTheme = true
    return { payload, label: 'Reset ke tema bawaan' }
  }

  if (parsed) {
    payload.solidColor = {
      backgroundLightArgb: parsed.argb,
      backgroundDarkArgb: parsed.argb,
      isDoodleEnabled: true
    }
    return { payload, label: `Warna #${parsed.hex}` }
  }

  if (media || url) {
    const imgBuf = media ? await downloadBuffer(sock, media.raw, media.info) : await fetchUrlBuffer(url!)
    if (!imgBuf?.length) throw new Error('Buffer gambar kosong atau gagal diunduh')
    const up = await uploadWallpaper(sock, imgBuf)
    payload.customImage = {
      directPath: up.directPath,
      mediaKey: up.mediaKey,
      fileEncSha256: up.fileEncSha256,
      fileSha256: up.fileSha256,
      dimLevel: 0
    }
    return { payload, label: media ? `Wallpaper (${media.info.dlType})` : 'Wallpaper dari URL' }
  }

  return null
}

const usage = (prefix: string, command: string): string =>
  `🎨 *GANTI TEMA & WALLPAPER GRUP*\n\n` +
  `• *Warna Hex:* ${prefix}${command} #ff69b4\n` +
  `• *Warna Cepat:* ${prefix}${command} pink\n` +
  `  _(pink, biru, ungu, hitam, hijau, merah, kuning, oren, putih)_\n` +
  `• *Wallpaper Foto:* Reply/kirim foto, dokumen gambar, atau link foto + ${prefix}${command}\n` +
  `• *Reset Bawaan:* ${prefix}${command} reset\n\n` +
  `${WM}`

export const __test = { parseThemeInput, encodeChatTheme, buildThemeMessage, sendTheme, resolveTheme, normId }

export default definePlugin({
  commands: [
    {
      name: 'tema',
      aliases: ['temagrup', 'theme', 'grouptheme'],
      description: 'Ganti tema/wallpaper grup (khusus owner, bot harus admin)',
      usage: 'tema [#ff69b4|pink|reset]',
      group: true,
      owner: true,
      botAdmin: true,
      async run(ctx: Ctx) {
        const { sock, m, text, prefix, command } = ctx
        const meta = ctx.group ?? (await sock.groupMetadata(m.chat).catch(() => null))
        if (!meta) {
          await m.reply('❌ Gagal mengambil metadata grup~')
          return
        }

        const q = text.trim()
        const media = pickMedia(m)
        const url = q.match(/^(https?:\/\/\S+)$/i)?.[1]

        if (!q && !media) {
          await m.reply(usage(prefix, command))
          return
        }

        await m.react('⏳')
        try {
          const choice = await resolveTheme(sock, q, media, url)
          if (!choice) {
            await m.reply(
              `Format tidak dikenali~ Gunakan kode hex (\`#ff69b4\`), nama warna (\`pink\`), reply foto/dokumen gambar, atau ketik \`${prefix}${command} reset\``
            )
            return
          }

          await sendTheme(
            sock,
            m.chat,
            choice.payload,
            { id: sock.user?.id, lid: sock.user?.lid },
            meta.addressingMode
          )

          await m.react('✅')
          await m.reply(`✅ Berhasil mengubah tema grup!\n🎨 *Tema:* ${choice.label}\n\n${WM}`)
        } catch (err) {
          await m.react('❌')
          await m.reply(`❌ Gagal mengubah tema grup:\n${(err as Error).message}`)
        }
      }
    }
  ]
})
