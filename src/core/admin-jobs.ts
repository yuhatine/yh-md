import type { GroupMetadata, ParticipantAction } from 'baileys'
import { jidNormalizedUser } from 'baileys'
import type { AdminJobRow } from './database.js'
import type { Runtime } from './runtime.js'

const INTERVAL_MS = 2000

interface JobParams {
  group?: string
  user?: string
}

/** Eksekusi satu job admin dari panel web. Hasil dikembalikan sebagai JSON string. */
export async function runAdminJob(rt: Runtime, job: AdminJobRow): Promise<string> {
  const sock = rt.sock
  if (!sock) throw new Error('Bot belum terhubung')
  const p = JSON.parse(job.params) as JobParams

  switch (job.action) {
    case 'kick':
    case 'add':
    case 'promote':
    case 'demote': {
      if (!p.group || !p.user) throw new Error('group dan user wajib diisi')
      const action = (job.action === 'kick' ? 'remove' : job.action) as ParticipantAction
      const res = await sock.groupParticipantsUpdate(p.group, [p.user], action)
      return JSON.stringify(res)
    }
    case 'list_groups': {
      const all = (await sock.groupFetchAllParticipating()) as Record<string, GroupMetadata>
      const groups = Object.values(all)
        .map((g) => ({ id: g.id, subject: g.subject, size: g.participants.length }))
        .sort((a, b) => a.subject.localeCompare(b.subject))
      return JSON.stringify(groups)
    }
    case 'group_info': {
      if (!p.group) throw new Error('group wajib diisi')
      const meta = await sock.groupMetadata(p.group)
      return JSON.stringify({
        id: meta.id,
        subject: meta.subject,
        participants: meta.participants.map((pt) => ({
          id: (pt as { id?: string }).id ?? '',
          admin: (pt as { admin?: string | null }).admin ?? null
        }))
      })
    }
    case 'list_targets': {
      // target kirim pesan = yang benar-benar ada di akun bot: grup (live),
      // nomor yang pernah berinteraksi, dan channel yang pernah dilihat.
      const own = sock.user?.id ? jidNormalizedUser(sock.user.id) : null

      const all = (await sock.groupFetchAllParticipating()) as Record<string, GroupMetadata>
      const groups = Object.values(all)
        .map((g) => ({ id: g.id, name: g.subject }))
        .sort((a, b) => a.name.localeCompare(b.name))

      const numbers = new Map<string, string | null>()
      for (const c of rt.db.listChats('user')) numbers.set(c.jid, c.name)
      for (const u of rt.db.listUserContacts()) if (!numbers.has(u.jid)) numbers.set(u.jid, u.name)
      if (own) numbers.delete(own)

      const channels = await Promise.all(
        rt.db.listChats('channel').map(async (c) => {
          let name = c.name
          if (!name) {
            try {
              const meta = await sock.newsletterMetadata('jid', c.jid)
              name = meta?.name ?? null
            } catch {
              name = null
            }
          }
          return { id: c.jid, name }
        })
      )

      return JSON.stringify({
        numbers: [...numbers.entries()]
          .map(([id, name]) => ({ id, name }))
          .sort((a, b) => (a.name ?? a.id).localeCompare(b.name ?? b.id)),
        groups,
        channels,
        updatedAt: Date.now()
      })
    }
    default:
      throw new Error(`aksi tidak dikenal: ${job.action}`)
  }
}

let busy = false

/** Proses job admin yang pending (dipanggil berkala). */
export async function processAdminJobs(rt: Runtime): Promise<number> {
  if (!rt.sock || busy) return 0
  busy = true
  let done = 0
  try {
    for (const job of rt.db.pendingAdminJobs(5)) {
      try {
        const result = await runAdminJob(rt, job)
        rt.db.finishAdminJob(job.id, 'done', result)
        rt.logger.info(`🛠️ ADMIN #${job.id} ${job.action} selesai`)
        done++
      } catch (err) {
        rt.db.finishAdminJob(job.id, 'failed', null, (err as Error).message)
        rt.logger.error({ err }, `ADMIN #${job.id} ${job.action} gagal`)
      }
    }
  } finally {
    busy = false
  }
  return done
}

/** Mulai pemroses job admin berkala (sekali per proses). */
export function startAdminJobs(rt: Runtime): NodeJS.Timeout {
  const timer = setInterval(() => void processAdminJobs(rt), INTERVAL_MS)
  timer.unref()
  return timer
}
