import { NextResponse } from 'next/server'
import { errorMessage, fail, guard } from '@/lib/api'
import { readLogs } from '@/lib/botdb'

export async function GET(req: Request) {
  const denied = await guard('logs')
  if (denied) return denied

  const params = new URL(req.url).searchParams
  const limit = Math.min(500, Math.max(1, Number(params.get('limit')) || 100))
  const q = (params.get('q') ?? '').trim().slice(0, 100)

  try {
    return NextResponse.json(readLogs(limit, q))
  } catch (err) {
    return fail(errorMessage(err), 500)
  }
}
