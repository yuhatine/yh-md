import { NextResponse } from 'next/server'
import { errorMessage, fail, guard } from '@/lib/api'
import { getStatus, killProcess, restartBot, startBot, stopBot } from '@/lib/bot'

export async function POST(req: Request, { params }: { params: Promise<{ action: string }> }) {
  const denied = await guard('dashboard')
  if (denied) return denied

  const { action } = await params
  const body = (await req.json().catch(() => ({}))) as { pid?: unknown }

  try {
    let message: string
    switch (action) {
      case 'start':
        message = await startBot()
        break
      case 'stop':
        message = await stopBot()
        break
      case 'restart':
        message = await restartBot()
        break
      case 'kill':
        message = await killProcess(Number(body.pid))
        break
      default:
        return fail('Aksi tidak dikenal.', 404)
    }
    return NextResponse.json({ ok: true, message, status: await getStatus() })
  } catch (err) {
    return fail(errorMessage(err), 500)
  }
}
