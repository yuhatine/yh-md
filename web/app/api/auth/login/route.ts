import { NextResponse } from 'next/server'
import { cookies } from 'next/headers'
import {
  checkLogin,
  clearLoginFailures,
  createSessionToken,
  loginBlockSeconds,
  recordLoginFailure,
  SESSION_COOKIE,
  SESSION_MAX_AGE
} from '@/lib/auth'
import { fail } from '@/lib/api'

export async function POST(req: Request) {
  const body = (await req.json().catch(() => null)) as { username?: unknown; password?: unknown } | null
  const username = typeof body?.username === 'string' ? body.username : ''
  const password = typeof body?.password === 'string' ? body.password : ''
  if (!username || !password) return fail('Username dan password wajib diisi.')

  const ip = (req.headers.get('x-forwarded-for') ?? '').split(',')[0]?.trim() || 'local'
  const attemptKey = `${username.toLowerCase()}|${ip}`
  const blocked = loginBlockSeconds(attemptKey)
  if (blocked > 0) return fail(`Terlalu banyak percobaan masuk. Coba lagi dalam ${blocked} detik.`, 429)
  if (!checkLogin(username, password)) {
    recordLoginFailure(attemptKey)
    return fail('Username atau password salah.', 401)
  }
  clearLoginFailures(attemptKey)

  const jar = await cookies()
  jar.set({
    name: SESSION_COOKIE,
    value: createSessionToken(username),
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    maxAge: SESSION_MAX_AGE
  })
  return NextResponse.json({ ok: true, username })
}
