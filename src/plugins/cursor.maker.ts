/**
 * Name : Web to Cursor Animation
 * Usage : .cursor <url> [opsi]
 * Alias : .kursor .cursorrebuild .web2animation .web2anim
 */

import { spawn } from 'node:child_process'
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises'
import { createRequire } from 'node:module'
import os from 'node:os'
import path from 'node:path'
import type { WAMessage } from 'baileys'
import { definePlugin, type Command, type Ctx } from '../core/plugin.js'
import { formatDuration } from '../core/utils.js'

const require = createRequire(import.meta.url)
const RENDERER = path.join(
  path.dirname(require.resolve('@webiko/cursor/package.json')),
  'bin',
  'webiko-render.js'
)

const FFMPEG = process.env.FFMPEG_PATH ?? 'ffmpeg'
/** Batas keras satu render (proses dimatikan jika lewat). */
const MAX_RENDER_MS = 15 * 60_000
/** Di atas ini video dikompres / dikirim sebagai dokumen. */
const MAX_CHAT_BYTES = 15 * 1024 * 1024
const PROGRESS_MS = 15_000

/** Flag bernilai yang boleh dipakai user (dengan validasi bentuknya). */
const VALUE_FLAGS: Record<string, RegExp> = {
  size: /^\d{2,4}x\d{2,4}$/,
  fps: /^\d{1,2}$/,
  speed: /^\d+(\.\d+)?$/,
  quality: /^\d{1,3}$/,
  hold: /^\d{1,6}$/,
  intro: /^\d+(\.\d+)?$/,
  outro: /^\d+(\.\d+)?$/,
  timeout: /^\d{2,4}$/
}
const BOOL_FLAGS = new Set(['no-intro', 'no-outro', 'no-hud', 'no-tour', 'blur', 'cpu-encode'])

/** Dokumentasi opsi, dipakai di balasan '.cursor' dan '.help cursor'. */
const OPTION_HELP = [
  '*Opsi bernilai* (tulis setelah URL, format --nama=nilai):',
  '• --size=WxH · string piksel · default 1280x720 · contoh 720x1280',
  '• --fps=N · integer · default 30 · semakin tinggi semakin halus',
  '• --speed=X · desimal · default 1 · 0.5 lambat, 2 cepat',
  '• --quality=N · integer 1-100 · default 85 · kualitas JPEG per frame',
  '• --hold=MS · integer milidetik · default 1500 · tahan halaman selesai',
  '• --intro=DETIK · desimal · default 1.6 · kursor berputar di awal',
  '• --outro=DETIK · desimal · default 1.8 · kursor berkumpul di akhir',
  '• --timeout=DETIK · integer · default 600 · batas tunggu build halaman',
  '',
  '*Opsi boolean* (cukup tulis namanya, tanpa nilai):',
  '• --no-intro · tanpa intro',
  '• --no-outro · tanpa outro, potong setelah hold',
  '• --no-hud · sembunyikan toolbar bawah',
  '• --no-tour · jangan auto-scroll halaman',
  '• --blur · pertahankan backdrop-filter (lebih lambat)',
  '• --cpu-encode · paksa encoder software libx264'
]

const G = globalThis as typeof globalThis & { __yhCursorRendering?: boolean }

const hasScheme = (s: string) => /^[a-z][a-z\d+.-]*:/i.test(s)
const looksLikeHost = (s: string) => /^[^\s/\\]+\.[^\s/\\]+(:\d+)?(\/|$)/.test(s)
const isUrl = (s: string) => /^https?:\/\//i.test(s) || (!hasScheme(s) && looksLikeHost(s))
const withScheme = (s: string) => (/^https?:\/\//i.test(s) ? s : `https://${s}`)

function isPrivateHost(url: string): boolean {
  try {
    const host = new URL(url).hostname.toLowerCase()
    if (['localhost', '0.0.0.0', '::1', '[::1]'].includes(host)) return true
    if (/^(127\.|10\.|192\.168\.|169\.254\.)/.test(host)) return true
    return /^172\.(1[6-9]|2\d|3[01])\./.test(host)
  } catch {
    return false
  }
}

/** Flag renderer yang diizinkan; --url/--out/--status-file selalu diatur plugin. */
function parseFlags(args: string[]): string[] {
  const out: string[] = []
  for (const arg of args.slice(1)) {
    const match = /^--([\w-]+)(?:=(.*))?$/.exec(arg)
    if (!match) continue
    const name = match[1]!
    const value = match[2]
    if (VALUE_FLAGS[name]) {
      if (value && VALUE_FLAGS[name]!.test(value)) out.push(`--${name}=${value}`)
    } else if (BOOL_FLAGS.has(name)) {
      out.push(`--${name}`)
    }
  }
  return out
}

interface StatusData {
  phase?: string
  frame?: number
  frameEstimate?: number
  layers?: number
  layersTotal?: number
  etaSeconds?: number | null
  videoSeconds?: number
}

async function readStatus(file: string): Promise<StatusData | null> {
  try {
    return JSON.parse(await readFile(file, 'utf8')) as StatusData
  } catch {
    return null
  }
}

function progressText(url: string, s: StatusData): string {
  const lines = ['🎬 *Cursor rebuild render*', url]
  if (s.phase) lines.push(`Fase: ${s.phase}`)
  if (typeof s.frame === 'number') lines.push(`Frame: ${s.frame}${s.frameEstimate ? `/${s.frameEstimate}` : ''}`)
  if (typeof s.layers === 'number' && s.layersTotal) lines.push(`Layer: ${s.layers}/${s.layersTotal}`)
  if (typeof s.etaSeconds === 'number' && s.etaSeconds > 0) lines.push(`ETA: ${formatDuration(s.etaSeconds * 1000)}`)
  return lines.join('\n')
}

/** Jalankan renderer resmi @webiko/cursor sampai selesai. */
function render(url: string, out: string, flags: string[], statusFile: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(
      process.execPath,
      [RENDERER, `--url=${url}`, `--out=${out}`, `--status-file=${statusFile}`, ...flags],
      { cwd: path.dirname(out), stdio: ['ignore', 'ignore', 'pipe'] }
    )
    let stderr = ''
    let timedOut = false
    const timer = setTimeout(() => {
      timedOut = true
      child.kill('SIGKILL')
    }, MAX_RENDER_MS)

    child.stderr.on('data', (chunk: Buffer) => {
      stderr = (stderr + chunk.toString()).slice(-4000)
    })
    child.on('error', (err) => {
      clearTimeout(timer)
      reject(err)
    })
    child.on('close', (code) => {
      clearTimeout(timer)
      if (code === 0 && !timedOut) return resolve()
      reject(
        new Error(
          timedOut
            ? `Render melewati batas ${MAX_RENDER_MS / 60_000} menit.`
            : stderr.trim() || `Renderer keluar dengan kode ${code}.`
        )
      )
    })
  })
}

function ffmpeg(args: string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(FFMPEG, args, { stdio: ['ignore', 'ignore', 'pipe'] })
    let stderr = ''
    child.stderr.on('data', (chunk: Buffer) => {
      stderr = (stderr + chunk.toString()).slice(-2000)
    })
    child.on('error', reject)
    child.on('close', (code) => {
      if (code === 0) return resolve()
      reject(new Error(`ffmpeg keluar dengan kode ${code}: ${stderr.trim().slice(-300)}`))
    })
  })
}

/** Kecilkan video agar muat dikirim sebagai pesan video WhatsApp. */
async function shrinkVideo(file: string): Promise<string> {
  const out = file.replace(/\.mp4$/i, '-chat.mp4')
  await ffmpeg([
    '-y',
    '-i',
    file,
    '-vf',
    "scale='min(1280,iw)':-2",
    '-c:v',
    'libx264',
    '-preset',
    'veryfast',
    '-crf',
    '27',
    '-maxrate',
    '2M',
    '-bufsize',
    '4M',
    '-c:a',
    'aac',
    '-b:a',
    '128k',
    '-movflags',
    '+faststart',
    out
  ])
  return out
}

const cursor: Command = {
  name: 'cursor',
  aliases: ['kursor', 'cursorrebuild', 'web2animation', 'web2anim'],
  description: 'Ubah situs web jadi animasi cursor rebuild (MP4)',
  usage: 'cursor <url> [opsi]',
  details: OPTION_HELP,
  cooldown: 60_000,
  async run({ sock, m, args, rt, isOwner, prefix }: Ctx) {
    const target = args[0]?.trim()
    if (!target || !isUrl(target)) {
      return void (await m.reply(
        [
          '🎬 *Web → Cursor Animation*',
          '',
          'Ubah situs web jadi animasi cursor rebuild (MP4).',
          `Contoh: ${prefix}cursor example.com`,
          '',
          ...OPTION_HELP,
          '',
          'Batas proses: 15 menit per render.'
        ].join('\n')
      ))
    }

    const url = withScheme(target)
    if (!isOwner && isPrivateHost(url)) {
      return void (await m.reply('⚠️ URL lokal/private tidak diizinkan.'))
    }
    if (G.__yhCursorRendering) {
      return void (await m.reply('⏳ Masih ada render yang berjalan. Coba lagi sebentar lagi.'))
    }

    G.__yhCursorRendering = true
    const dir = await mkdtemp(path.join(os.tmpdir(), 'yh-cursor-'))
    const out = path.join(dir, 'cursor.mp4')
    const statusFile = path.join(dir, 'status.json')
    let status: WAMessage | undefined
    let poll: ReturnType<typeof setInterval> | undefined

    try {
      const userFlags = parseFlags(args)
      const has = (name: string) => userFlags.some((f) => f === `--${name}` || f.startsWith(`--${name}=`))
      const flags = [
        ...(has('size') ? [] : ['--size=1280x720']),
        ...(has('fps') ? [] : ['--fps=30']),
        ...(has('timeout') ? [] : ['--timeout=600']),
        ...userFlags
      ]

      status = await m.reply(progressText(url, {}))
      poll = setInterval(() => {
        void (async () => {
          const data = await readStatus(statusFile)
          if (!data || !status) return
          await sock.sendMessage(m.chat, { text: progressText(url, data), edit: status.key }).catch(() => undefined)
        })()
      }, PROGRESS_MS)

      rt.logger.info(`CURSOR render ${url} (${flags.join(' ')})`)
      await render(url, out, flags, statusFile)
      if (poll) clearInterval(poll)

      const info = await stat(out)
      let file = out
      let asDocument = false
      if (info.size > MAX_CHAT_BYTES) {
        try {
          file = await shrinkVideo(out)
          asDocument = (await stat(file)).size > MAX_CHAT_BYTES
        } catch (err) {
          rt.logger.warn({ err }, 'Gagal mengompres video cursor')
          asDocument = true
        }
      }

      const final = await readStatus(statusFile)
      const seconds = final?.videoSeconds
        ? ` (${formatDuration(final.videoSeconds * 1000)} video)`
        : ''
      const caption = `🎬 *Cursor rebuild*${seconds}\n${url}`

      if (asDocument) {
        await m.send({
          document: { url: file },
          mimetype: 'video/mp4',
          fileName: 'cursor.mp4',
          caption: `${caption}\n_Ukuran besar, dikirim sebagai dokumen._`
        })
      } else {
        await m.send({ video: { url: file }, mimetype: 'video/mp4', caption })
      }

      if (status) {
        await sock.sendMessage(m.chat, { text: `✅ Render selesai${seconds}`, edit: status.key }).catch(() => undefined)
      }
    } catch (err) {
      const message = ((err as Error).message ?? String(err)).slice(0, 400)
      rt.logger.error({ err }, 'Render cursor gagal')
      if (status) {
        await sock.sendMessage(m.chat, { text: `❌ Render gagal.\n${message}`, edit: status.key }).catch(() => undefined)
      } else {
        await m.reply(`❌ Render gagal.\n${message}`)
      }
    } finally {
      if (poll) clearInterval(poll)
      G.__yhCursorRendering = false
      await rm(dir, { recursive: true, force: true }).catch(() => undefined)
    }
  }
}

export default definePlugin({ commands: [cursor] })
