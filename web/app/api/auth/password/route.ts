import { NextResponse } from 'next/server'
import { changePassword, checkLogin, getSession } from '@/lib/auth'
import { fail, guard } from '@/lib/api'

export async function POST(req: Request) {
  const denied = await guard()
  if (denied) return denied

  const body = (await req.json().catch(() => null)) as { current?: unknown; next?: unknown } | null
  const current = typeof body?.current === 'string' ? body.current : ''
  const next = typeof body?.next === 'string' ? body.next : ''
  if (!current || !next) return fail('Password lama dan baru wajib diisi.')
  if (next.length < 4) return fail('Password baru minimal 4 karakter.')

  const username = (await getSession()) ?? ''
  if (!checkLogin(username, current)) return fail('Password lama salah.', 401)
  if (!changePassword(current, next)) return fail('Gagal mengubah password.', 500)
  return NextResponse.json({ ok: true })
}
