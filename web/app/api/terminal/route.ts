import { NextResponse } from 'next/server'
import { fail, guard } from '@/lib/api'
import { capturePane, isRunning, sendInput } from '@/lib/bot'
import { TMUX_SESSION } from '@/lib/paths'

export async function GET() {
  const denied = await guard('terminal')
  if (denied) return denied
  const running = await isRunning()
  return NextResponse.json({ running, session: TMUX_SESSION, snapshot: running ? await capturePane() : '' })
}

export async function POST(req: Request) {
  const denied = await guard('terminal')
  if (denied) return denied
  const body = (await req.json().catch(() => null)) as { data?: unknown } | null
  if (typeof body?.data !== 'string') return fail('data wajib string.')
  if (!(await isRunning())) return fail('Bot tidak berjalan.', 409)
  await sendInput(body.data)
  return NextResponse.json({ ok: true })
}
