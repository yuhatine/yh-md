import { NextResponse } from 'next/server'
import { errorMessage, fail, guard } from '@/lib/api'
import { isRunning } from '@/lib/bot'
import { botDbPath, enqueueMessages, listOutbox } from '@/lib/botdb'

export async function GET(req: Request) {
  const denied = await guard('message')
  if (denied) return denied

  const limit = Math.min(200, Math.max(1, Number(new URL(req.url).searchParams.get('limit')) || 50))
  try {
    return NextResponse.json({
      dbPath: botDbPath(),
      running: await isRunning(),
      entries: listOutbox(limit)
    })
  } catch (err) {
    return fail(errorMessage(err), 500)
  }
}

export async function POST(req: Request) {
  const denied = await guard('message')
  if (denied) return denied

  const body = (await req.json().catch(() => null)) as { target?: unknown; text?: unknown } | null
  const rawTargets = typeof body?.target === 'string' ? body.target : ''
  const text = typeof body?.text === 'string' ? body.text : ''

  const targets = [
    ...new Set(
      rawTargets
        .split(/[\s,;]+/)
        .map((t) => t.trim())
        .filter(Boolean)
    )
  ]
  if (!targets.length) return fail('Target wajib diisi (nomor atau JID).')
  if (!text.trim()) return fail('Pesan tidak boleh kosong.')
  if (text.length > 4000) return fail('Pesan maksimal 4000 karakter.')

  const invalid = targets.filter((t) => (t.includes('@') ? false : t.replace(/\D/g, '').length < 8))
  if (invalid.length) return fail(`Target tidak valid: ${invalid.join(', ')}`)

  try {
    const ids = enqueueMessages(targets, text)
    return NextResponse.json({ ok: true, ids, queued: targets.length })
  } catch (err) {
    return fail(errorMessage(err), 500)
  }
}
