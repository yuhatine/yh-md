import type { Runtime } from './runtime.js'

const INTERVAL_MS = 2000

/** Normalisasi target: JID apa adanya, atau nomor telepon → @s.whatsapp.net. */
export function normalizeTarget(target: string): string {
  const t = target.trim()
  if (t.includes('@')) return t
  return `${t.replace(/\D/g, '')}@s.whatsapp.net`
}

let flushing = false

/**
 * Kirim semua pesan pending di tabel outbox lewat socket bot.
 * Dipanggil berkala; aman dipanggil saat socket belum siap.
 */
export async function flushOutbox(rt: Runtime): Promise<number> {
  const sock = rt.sock
  if (!sock || flushing) return 0
  flushing = true
  let sent = 0
  try {
    for (const row of rt.db.pendingMessages(10)) {
      try {
        await sock.sendMessage(normalizeTarget(row.target), { text: row.text })
        rt.db.markMessage(row.id, 'sent')
        rt.logger.info(`📤 OUTBOX #${row.id} terkirim → ${row.target}`)
        sent++
      } catch (err) {
        rt.db.markMessage(row.id, 'failed', (err as Error).message)
        rt.logger.error({ err }, `OUTBOX #${row.id} gagal`)
      }
    }
  } finally {
    flushing = false
  }
  return sent
}

/** Mulai pengirim outbox berkala (sekali per proses). */
export function startOutbox(rt: Runtime): NodeJS.Timeout {
  const timer = setInterval(() => void flushOutbox(rt), INTERVAL_MS)
  timer.unref()
  return timer
}
