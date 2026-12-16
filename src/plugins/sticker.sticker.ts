/**
 * Sticker (.sticker / .s / .stc)
 *
 * Reply gambar, GIF, WebP, atau video → stiker 512×512
 * (center-crop, sudut sedikit membulat, EXIF pack Yh-MD).
 *
 * Batch: album WhatsApp (blok gambar/video yang digabung) dan media
 * beruntun diproses bergiliran. Setelah satu stiker selesai, stiker
 * berikutnya dibuat 3 menit kemudian agar tidak spam.
 */

import { normalizeMessageContent, proto, type WAMessage, type WASocket } from 'baileys'
import { detectMediaInfo, downloadBuffer, EMPTY_MEDIA, quotedAsWAMessage, type MediaInfo } from '../core/media.js'
import { definePlugin, type Command } from '../core/plugin.js'
import type { Msg } from '../core/serialize.js'
import type { Runtime } from '../core/runtime.js'
import { buildStickerWithExif, isWebpAnimated } from '../core/sticker.js'

/** Jeda antar stiker dalam satu batch (3 menit). */
const BATCH_DELAY_MS = 3 * 60 * 1000
/** Waktu menunggu item album lain yang menyusul setelah command. */
const ALBUM_WINDOW_MS = 1500
/** Item album yang lebih tua dari ini dibuang. */
const ALBUM_TTL_MS = 15_000
/** Maksimum antrean stiker per pengirim. */
const MAX_QUEUE = 10
/** Maksimum item yang diproses dari satu album. */
const MAX_BATCH = 20

interface AlbumItem {
  raw: WAMessage
  info: MediaInfo
  timestamp: number
}

interface AlbumBucket {
  chat: string
  parentId: string
  sender: string
  items: Map<string, AlbumItem>
  updatedAt: number
}

type Processor = (job: StickerJob) => Promise<void>

export interface StickerJob {
  rt: Runtime
  chat: string
  key: proto.IMessageKey
  raw: WAMessage
  info: MediaInfo
  pack: string
  author: string
  sender: string
  delayMs: number
  process?: Processor
}

interface PendingAlbum {
  rt: Runtime
  chat: string
  sender: string
  pack: string
  author: string
  items: Map<string, AlbumItem>
  timer: NodeJS.Timeout | null
  delayMs: number
  process?: Processor
}

interface BatchState {
  albums: Map<string, AlbumBucket>
  pending: Map<string, PendingAlbum>
  queues: Map<string, StickerJob[]>
  timers: Map<string, NodeJS.Timeout>
  running: Set<string>
  notified: Set<string>
  sockets: WeakSet<object>
}

const G = globalThis as typeof globalThis & { __yhStickerBatch?: BatchState }
const state: BatchState = (G.__yhStickerBatch ??= {
  albums: new Map(),
  pending: new Map(),
  queues: new Map(),
  timers: new Map(),
  running: new Set(),
  notified: new Set(),
  sockets: new WeakSet()
})

const isVisual = (info: MediaInfo): boolean =>
  info.kind === 'image' || info.kind === 'video' || info.kind === 'webp'

/** Media visual dari pesan quoted lebih diutamakan daripada media di pesan command. */
function pickVisual(m: Msg, ownInfo: MediaInfo, quotedInfo: MediaInfo): { raw: WAMessage; info: MediaInfo } | null {
  if (m.quoted && isVisual(quotedInfo)) return { raw: quotedAsWAMessage(m), info: quotedInfo }
  if (isVisual(ownInfo)) return { raw: m.raw, info: ownInfo }
  return null
}

/** ID pesan album induk bila pesan ini bagian dari album (blok gambar/video WhatsApp). */
export function albumParentId(content: proto.IMessage | null | undefined): string | null {
  const assoc = content?.messageContextInfo?.messageAssociation
  if (!assoc || assoc.associationType !== proto.MessageAssociation.AssociationType.MEDIA_ALBUM) return null
  return assoc.parentMessageKey?.id ?? null
}

/** Ambil item album dari pesan mentah (null bila bukan media album). */
export function collectAlbumMedia(
  raw: WAMessage
): { parentId: string; chat: string; sender: string; id: string; item: AlbumItem } | null {
  const content = normalizeMessageContent(raw.message)
  if (!content) return null
  const info = detectMediaInfo(content)
  if (!isVisual(info)) return null
  const parentId = albumParentId(content)
  const chat = raw.key.remoteJid ?? ''
  const sender = raw.key.participant ?? raw.key.remoteJid ?? ''
  const id = raw.key.id ?? ''
  if (!parentId || !chat || !id) return null
  return { parentId, chat, sender, id, item: { raw, info, timestamp: Date.now() } }
}

function cleanupAlbums(): void {
  const now = Date.now()
  for (const [key, bucket] of state.albums) {
    if (now - bucket.updatedAt > ALBUM_TTL_MS) state.albums.delete(key)
  }
}

async function react(sock: WASocket, chat: string, key: proto.IMessageKey, emoji: string): Promise<void> {
  await sock.sendMessage(chat, { react: { text: emoji, key } }).catch(() => undefined)
}

async function runJob(job: StickerJob): Promise<void> {
  const sock = job.rt.sock
  if (!sock) return
  await react(sock, job.chat, job.key, '⏳')
  try {
    if (job.process) {
      await job.process(job)
    } else {
      const data = await downloadBuffer(sock, job.raw, job.info)
      if (!data?.length) throw new Error('Gagal mengunduh media.')
      const webp = await buildStickerWithExif(data, job.info.kind, job.pack, job.author, job.info.seconds)
      await sock.sendMessage(job.chat, { sticker: webp, isAnimated: isWebpAnimated(webp) })
    }
    await react(sock, job.chat, job.key, '✅')
  } catch (err) {
    job.rt.logger.error({ err }, 'Sticker gagal')
    await react(sock, job.chat, job.key, '❌')
    await sock
      .sendMessage(job.chat, { text: `❌ Gagal membuat stiker: ${(err as Error)?.message ?? String(err)}` })
      .catch(() => undefined)
  }
}

async function notifyQueue(sender: string): Promise<void> {
  if (state.notified.has(sender)) return
  const queue = state.queues.get(sender)
  const job = queue?.[0]
  if (!job || !queue) return
  state.notified.add(sender)
  const minutes = Math.max(1, Math.round((job.delayMs ?? BATCH_DELAY_MS) / 60_000))
  await job.rt.sock
    ?.sendMessage(job.chat, {
      text: `🧵 ${queue.length} media dalam antrean. Stiker dibuat bergiliran, tiap stiker berjarak ${minutes} menit.`
    })
    .catch(() => undefined)
}

function pump(sender: string): void {
  if (state.running.has(sender) || state.timers.has(sender)) return
  const queue = state.queues.get(sender)
  const job = queue?.shift()
  if (!job) {
    state.queues.delete(sender)
    state.notified.delete(sender)
    return
  }
  state.running.add(sender)
  void runJob(job).finally(() => {
    state.running.delete(sender)
    const rest = state.queues.get(sender)
    if (!rest?.length) {
      state.queues.delete(sender)
      state.notified.delete(sender)
      return
    }
    const timer = setTimeout(() => {
      state.timers.delete(sender)
      pump(sender)
    }, rest[0]?.delayMs ?? BATCH_DELAY_MS)
    timer.unref?.()
    state.timers.set(sender, timer)
    void notifyQueue(sender)
  })
}

export interface EnqueueOptions {
  delayMs?: number
  process?: Processor
}

/** Masukkan stiker ke antrean pengirim; stiker pertama langsung diproses. */
export function enqueueSticker(job: StickerJob, opts: EnqueueOptions = {}): 'queued' | 'full' {
  job.delayMs = opts.delayMs ?? job.delayMs ?? BATCH_DELAY_MS
  job.process = opts.process ?? job.process
  const queue = state.queues.get(job.sender) ?? []
  if (queue.length >= MAX_QUEUE) return 'full'
  queue.push(job)
  state.queues.set(job.sender, queue)
  pump(job.sender)
  return 'queued'
}

export interface AlbumRequest {
  rt: Runtime
  chat: string
  sender: string
  parentId: string
  self: AlbumItem
  pack: string
  author: string
}

async function flushAlbum(pending: PendingAlbum): Promise<void> {
  const sock = pending.rt.sock
  const list = [...pending.items.entries()]
    .sort((a, b) => a[1].timestamp - b[1].timestamp)
    .slice(0, MAX_BATCH)
  if (!list.length) return
  const minutes = Math.max(1, Math.round(pending.delayMs / 60_000))
  await sock
    ?.sendMessage(pending.chat, {
      text: `🧵 Album: ${list.length} media diproses bergiliran, tiap stiker berjarak ${minutes} menit.`
    })
    .catch(() => undefined)

  let queued = 0
  for (const [, item] of list) {
    const res = enqueueSticker(
      {
        rt: pending.rt,
        chat: pending.chat,
        key: item.raw.key,
        raw: item.raw,
        info: item.info,
        pack: pending.pack,
        author: pending.author,
        sender: pending.sender,
        delayMs: pending.delayMs,
        process: pending.process
      },
      { delayMs: pending.delayMs, process: pending.process }
    )
    if (res === 'queued') queued++
  }
  if (queued < list.length) {
    await sock
      ?.sendMessage(pending.chat, { text: `⚠️ Antrean penuh, ${list.length - queued} media dilewati.` })
      .catch(() => undefined)
  }
}

/**
 * Kumpulkan item album (yang sudah masuk buffer + item command ini),
 * tunggu item lain menyusul selama windowMs, lalu masukkan ke antrean.
 */
export function scheduleAlbum(req: AlbumRequest, windowMs = ALBUM_WINDOW_MS, opts: EnqueueOptions = {}): void {
  const bucketKey = `${req.chat}|${req.parentId}`
  const bucket = state.albums.get(bucketKey)
  state.albums.delete(bucketKey)

  const items = new Map<string, AlbumItem>(bucket?.items ?? [])
  const selfId = req.self.raw.key.id ?? ''
  if (selfId) items.set(selfId, req.self)

  const existing = state.pending.get(bucketKey)
  if (existing) {
    for (const [id, item] of items) if (!existing.items.has(id)) existing.items.set(id, item)
    return
  }

  const pending: PendingAlbum = {
    rt: req.rt,
    chat: req.chat,
    sender: req.sender,
    pack: req.pack,
    author: req.author,
    items,
    timer: null,
    delayMs: opts.delayMs ?? BATCH_DELAY_MS,
    process: opts.process
  }
  pending.timer = setTimeout(() => {
    state.pending.delete(bucketKey)
    void flushAlbum(pending)
  }, windowMs)
  pending.timer.unref?.()
  state.pending.set(bucketKey, pending)
}

/** Pasang listener album pada socket (idempoten per socket). */
function setup(sock: WASocket): void {
  if (state.sockets.has(sock)) return
  state.sockets.add(sock)
  sock.ev.on('messages.upsert', ({ messages, type }) => {
    if (type !== 'notify') return
    for (const raw of messages) {
      const got = collectAlbumMedia(raw)
      if (!got) continue
      const bucketKey = `${got.chat}|${got.parentId}`
      const pending = state.pending.get(bucketKey)
      if (pending && pending.sender === got.sender) {
        if (!pending.items.has(got.id)) pending.items.set(got.id, got.item)
        continue
      }
      const bucket = state.albums.get(bucketKey) ?? {
        chat: got.chat,
        parentId: got.parentId,
        sender: got.sender,
        items: new Map<string, AlbumItem>(),
        updatedAt: 0
      }
      bucket.items.set(got.id, got.item)
      bucket.updatedAt = Date.now()
      bucket.sender = got.sender
      state.albums.set(bucketKey, bucket)
    }
    cleanupAlbums()
  })
}

const sticker: Command = {
  name: 'sticker',
  aliases: ['s', 'stc'],
  description: 'Ubah gambar/GIF/WebP/video menjadi stiker',
  usage: 'sticker [pack|author]',
  details: [
    'Batch/album: kirim banyak gambar sekaligus (album WhatsApp) atau beruntun.',
    'Stiker dibuat bergiliran: setelah satu stiker selesai, stiker berikutnya menunggu 3 menit agar tidak spam.',
    `Maksimum ${MAX_QUEUE} media menunggu per pengirim.`
  ],
  async run({ rt, m, text, prefix, command }) {
    const ownInfo = detectMediaInfo(normalizeMessageContent(m.raw.message))
    const quotedInfo = m.quoted ? detectMediaInfo(m.quoted.message) : EMPTY_MEDIA
    const visual = pickVisual(m, ownInfo, quotedInfo)

    if (!visual) {
      return void (await m.reply(
        `✦ *STICKER* ✦\n\n` +
          `Reply gambar, GIF, WebP, atau video dengan \`${prefix}${command}\`.\n` +
          `Custom pack: \`${prefix}${command} Pack|Author\``
      ))
    }

    const rest = text.trim()
    const [customPack, customAuth] = rest.includes('|') ? rest.split('|').map((s) => s.trim()) : [rest, '']
    const packname = customPack || rt.config.bot.name
    const author = customAuth || m.pushName || rt.config.bot.name

    const content = normalizeMessageContent(m.raw.message)
    const parentId = content ? albumParentId(content) : null

    if (parentId && isVisual(ownInfo)) {
      await m.react('⏳').catch(() => undefined)
      scheduleAlbum({
        rt,
        chat: m.chat,
        sender: m.sender,
        parentId,
        self: { raw: m.raw, info: ownInfo, timestamp: Date.now() },
        pack: packname,
        author
      })
      return
    }

    const res = enqueueSticker({
      rt,
      chat: m.chat,
      key: m.key,
      raw: visual.raw,
      info: visual.info,
      pack: packname,
      author,
      sender: m.sender,
      delayMs: BATCH_DELAY_MS
    })
    if (res === 'full') {
      await m.reply(`⚠️ Antrean stiker penuh (${MAX_QUEUE}). Tunggu stiker sebelumnya selesai.`)
    }
  }
}

export default definePlugin({ commands: [sticker], setup })

/** Diekspor untuk pengujian lokal (bukan bagian dari API plugin). */
export const __test = {
  pickVisual,
  albumParentId,
  collectAlbumMedia,
  enqueueSticker,
  scheduleAlbum,
  state,
  BATCH_DELAY_MS,
  ALBUM_WINDOW_MS,
  reset() {
    for (const timer of state.timers.values()) clearTimeout(timer)
    for (const pending of state.pending.values()) if (pending.timer) clearTimeout(pending.timer)
    state.albums.clear()
    state.pending.clear()
    state.queues.clear()
    state.timers.clear()
    state.running.clear()
    state.notified.clear()
  }
}
