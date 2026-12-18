/**
 * Name : AFK
 * Usage : .afk <alasan>
 * Contoh : .afk Solat subuh
 */

import type { WAMessage, WASocket } from 'baileys'
import { definePlugin, type Ctx } from '../core/plugin.js'
import { serialize } from '../core/serialize.js'
import type { Runtime } from '../core/runtime.js'

export interface AfkEntry {
  reason: string
  /** epoch ms saat AFK dimulai */
  since: number
}

// state dibagi lewat globalThis supaya tetap sama setelah hot reload
const STORE_KEY = Symbol.for('yh-md.afk.store')
const ATTACHED_KEY = Symbol.for('yh-md.afk.attached')
const store: Map<string, AfkEntry> = ((globalThis as any)[STORE_KEY] ??= new Map<string, AfkEntry>())

/** "1 jam 5 menit 3 detik" dari durasi ms. */
export function formatDuration(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000))
  const d = Math.floor(total / 86400)
  const h = Math.floor((total % 86400) / 3600)
  const min = Math.floor((total % 3600) / 60)
  const s = total % 60

  const parts: string[] = []
  if (d) parts.push(`${d} hari`)
  if (h) parts.push(`${h} jam`)
  if (min) parts.push(`${min} menit`)
  if (s || !parts.length) parts.push(`${s} detik`)
  return parts.join(' ')
}

/** Cek apakah pesan adalah command .afk (jangan dianggap "kembali"). */
export function isAfkCommand(text: string, prefixes: string[]): boolean {
  const t = text.trim()
  return prefixes.some((p) => {
    if (!t.startsWith(p)) return false
    const rest = t.slice(p.length).trimStart().toLowerCase()
    return rest === 'afk' || rest.startsWith('afk ') || rest.startsWith('afk\t')
  })
}

export function getAfk(id: string): AfkEntry | undefined {
  return store.get(id)
}

/** Simpan AFK untuk semua id yang diketahui (PN + LID). */
export function setAfk(ids: string[], reason: string): AfkEntry {
  const entry: AfkEntry = { reason: reason.trim() || 'Tanpa alasan', since: Date.now() }
  for (const id of new Set(ids.filter(Boolean))) store.set(id, entry)
  return entry
}

/** Hapus AFK (semua id milik entri yang sama) dan kembalikan datanya. */
export function clearAfk(id: string): AfkEntry | undefined {
  const entry = store.get(id)
  if (!entry) return undefined
  for (const [key, value] of store) if (value === entry) store.delete(key)
  return entry
}

/** Pantau semua pesan masuk: jika pengirim sedang AFK, akhiri dan jelaskan. */
export async function handleUpsert(
  sock: WASocket,
  rt: Runtime,
  ev: { messages: WAMessage[]; type: string }
): Promise<void> {
  if (ev.type !== 'notify' || !rt.enabled || !store.size) return

  for (const raw of ev.messages) {
    try {
      if (!raw.message) continue
      const m = await serialize(sock, raw)
      if (!m || m.type === 'protocolMessage' || m.type === 'reactionMessage') continue
      if (isAfkCommand(m.text, rt.config.prefixes)) continue

      const entry = clearAfk(m.sender)
      if (!entry) continue
      const name = m.pushName || m.senderNumber || 'kamu'
      await sock.sendMessage(
        m.chat,
        {
          text:
            `👋 Selamat datang kembali, ${name}!\n` +
            `⏱️ AFK selama ${formatDuration(Date.now() - entry.since)}\n` +
            `📝 Alasan: ${entry.reason}`
        },
        { quoted: raw }
      )
    } catch {
      // abaikan pesan yang gagal diproses
    }
  }
}

export const __test = { store, formatDuration, isAfkCommand, handleUpsert, getAfk, setAfk, clearAfk }

export default definePlugin({
  commands: [
    {
      name: 'afk',
      description: 'Tandai sedang AFK; otomatis berhenti saat mengirim pesan',
      usage: 'afk <alasan>',
      async run({ m, text }: Ctx) {
        const reason = text.trim()
        if (!reason) {
          await m.reply(`😴 *AFK*\n\nPenggunaan: .afk <alasan>\nContoh: .afk Solat subuh`)
          return
        }

        setAfk([m.sender, ...m.senderIds], reason)
        await m.reply(
          `😴 AFK aktif.\n📝 Alasan: ${reason}\n\nKirim pesan apa saja untuk mengakhiri AFK.`
        )
      }
    }
  ],

  setup(sock, rt) {
    const marked = sock as unknown as Record<symbol, boolean>
    if (marked[ATTACHED_KEY]) return
    marked[ATTACHED_KEY] = true
    sock.ev.on('messages.upsert', (ev) => handleUpsert(sock, rt, ev))
  }
})
