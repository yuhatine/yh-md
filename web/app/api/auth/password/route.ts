import { NextResponse } from 'next/server'
import { changeOwnPassword, MIN_PASSWORD_LENGTH } from '@/lib/auth'
import { currentUser, fail, guard } from '@/lib/api'

export async function POST(req: Request) {
  const denied = await guard()
  if (denied) return denied

  const body = (await req.json().catch(() => null)) as { current?: unknown; next?: unknown } | null
  const current = typeof body?.current === 'string' ? body.current : ''
  const next = typeof body?.next === 'string' ? body.next : ''
  if (!current || !next) return fail('Password lama dan baru wajib diisi.')
  if (next.length < MIN_PASSWORD_LENGTH) return fail(`Password baru minimal ${MIN_PASSWORD_LENGTH} karakter.`)

  const user = await currentUser()
  if (!user) return fail('Unauthorized', 401)
  if (!changeOwnPassword(user.username, current, next)) return fail('Password lama salah.', 401)
  return NextResponse.json({ ok: true })
}
