import { NextResponse } from 'next/server'
import { getSessionUser, type SessionUser } from './auth'
import type { Scope } from './scopes'

/** User sesi aktif (owner atau sub-user), null kalau belum login. */
export async function currentUser(): Promise<SessionUser | null> {
  return getSessionUser()
}

/**
 * Null kalau boleh lanjut, selain itu response 401/403 siap dikembalikan.
 * `scope` opsional: sub-user wajib punya scope tersebut; owner selalu boleh.
 */
export async function guard(scope?: Scope): Promise<NextResponse | null> {
  const user = await currentUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (scope && user.role !== 'owner' && !user.scopes.includes(scope)) {
    return NextResponse.json({ error: `Akses ditolak: butuh scope "${scope}".` }, { status: 403 })
  }
  return null
}

export function fail(message: string, status = 400): NextResponse {
  return NextResponse.json({ error: message }, { status })
}

export function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err)
}
