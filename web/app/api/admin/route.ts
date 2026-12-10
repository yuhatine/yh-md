import { NextResponse } from 'next/server'
import { errorMessage, fail, guard } from '@/lib/api'
import { isRunning } from '@/lib/bot'
import {
  botDbPath,
  enqueueAdminJob,
  listAdminJobs,
  listSettings,
  readSetting,
  writeSetting
} from '@/lib/botdb'
import type { AdminData, GroupInfo, GroupSummary } from '@/lib/types'

const JOB_ACTIONS = ['kick', 'add', 'promote', 'demote', 'list_groups', 'group_info'] as const
type JobAction = (typeof JOB_ACTIONS)[number]

const BAN_PREFIX = 'ban:user:'

function normalizeTarget(target: string): string {
  const t = target.trim()
  if (t.includes('@')) return t
  return `${t.replace(/\D/g, '')}@s.whatsapp.net`
}

export async function GET() {
  const denied = await guard('admin')
  if (denied) return denied

  try {
    const jobs = listAdminJobs(50)
    const mode = readSetting('mode') === 'self' ? 'self' : 'public'
    const limitRaw = Number(readSetting('limit:default'))

    let groups: GroupSummary[] | null = null
    let groupInfo: GroupInfo | null = null
    for (const job of jobs) {
      if (job.status !== 'done' || !job.result) continue
      try {
        if (!groups && job.action === 'list_groups') groups = JSON.parse(job.result) as GroupSummary[]
        if (!groupInfo && job.action === 'group_info') groupInfo = JSON.parse(job.result) as GroupInfo
      } catch {
        // hasil rusak, lewati
      }
      if (groups && groupInfo) break
    }

    const data: AdminData = {
      dbPath: botDbPath(),
      running: await isRunning(),
      mode,
      defaultLimit: Number.isFinite(limitRaw) && limitRaw >= 1 ? Math.floor(limitRaw) : 25,
      banned: listSettings(BAN_PREFIX).map((s) => s.key.slice(BAN_PREFIX.length)),
      jobs,
      pending: jobs.filter((j) => j.status === 'pending').length,
      groups,
      groupInfo
    }
    return NextResponse.json(data)
  } catch (err) {
    return fail(errorMessage(err), 500)
  }
}

export async function POST(req: Request) {
  const denied = await guard('admin')
  if (denied) return denied

  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null
  if (!body) return fail('Body tidak valid.')

  try {
    switch (body.kind) {
      case 'mode': {
        const value = body.value === 'self' ? 'self' : body.value === 'public' ? 'public' : null
        if (!value) return fail('Mode harus public atau self.')
        writeSetting('mode', value)
        return NextResponse.json({ ok: true })
      }
      case 'limit': {
        const n = Number(body.value)
        if (!Number.isFinite(n) || n < 1) return fail('Limit minimal 1.')
        writeSetting('limit:default', String(Math.floor(n)))
        return NextResponse.json({ ok: true })
      }
      case 'ban': {
        const raw = typeof body.target === 'string' ? body.target.trim() : ''
        const valid = raw.includes('@') ? raw.length > 3 : raw.replace(/\D/g, '').length >= 8
        if (!valid) return fail('Target tidak valid (nomor atau JID).')
        const target = normalizeTarget(raw)
        if (body.undo === true) writeSetting(`${BAN_PREFIX}${target}`, null)
        else writeSetting(`${BAN_PREFIX}${target}`, '1')
        return NextResponse.json({ ok: true, target })
      }
      case 'job': {
        const action = body.action as JobAction
        if (!JOB_ACTIONS.includes(action)) return fail('Aksi tidak dikenal.')
        const group = typeof body.group === 'string' ? body.group : undefined
        const user = typeof body.user === 'string' ? body.user : undefined
        const needUser = action === 'kick' || action === 'add' || action === 'promote' || action === 'demote'
        if (needUser && (!group || !user)) return fail('Grup dan user wajib diisi.')
        if (action === 'group_info' && !group) return fail('Grup wajib diisi.')
        const id = enqueueAdminJob(action, { group, user })
        return NextResponse.json({ ok: true, id })
      }
      default:
        return fail('Jenis aksi tidak dikenal.')
    }
  } catch (err) {
    return fail(errorMessage(err), 500)
  }
}
