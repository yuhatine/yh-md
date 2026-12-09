import { NextResponse } from 'next/server'
import { getSession } from './auth'

/** Null kalau login, selain itu response 401 siap dikembalikan. */
export async function guard(): Promise<NextResponse | null> {
  const user = await getSession()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  return null
}

export function fail(message: string, status = 400): NextResponse {
  return NextResponse.json({ error: message }, { status })
}

export function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err)
}
