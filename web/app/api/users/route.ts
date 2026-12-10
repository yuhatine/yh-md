import { NextResponse } from 'next/server'
import {
  createSubUser,
  deleteSubUser,
  getAuth,
  listSubUsers,
  updateSubUser,
  type SessionUser
} from '@/lib/auth'
import { currentUser, errorMessage, fail, guard } from '@/lib/api'
import { cleanScopes, SCOPES } from '@/lib/scopes'

/** Sub-user pengelola hanya boleh memberi scope yang dia punya sendiri. */
function requestedScopes(me: SessionUser, input: unknown): string[] {
  const scopes = cleanScopes(input)
  if (me.role !== 'owner') {
    const extra = scopes.filter((s) => !me.scopes.includes(s))
    if (extra.length) throw new Error(`Tidak bisa memberi scope yang tidak kamu miliki: ${extra.join(', ')}`)
  }
  return scopes
}

/** Tidak boleh mengubah user yang scope-nya melebihi scope pengelola. */
function canManage(me: SessionUser, targetScopes: string[]): boolean {
  return me.role === 'owner' || targetScopes.every((s) => me.scopes.includes(s))
}

export async function GET() {
  const denied = await guard('users')
  if (denied) return denied
  const me = await currentUser()
  if (!me) return fail('Unauthorized', 401)
  return NextResponse.json({
    owner: getAuth().username,
    me,
    scopes: SCOPES,
    users: listSubUsers()
  })
}

export async function POST(req: Request) {
  const denied = await guard('users')
  if (denied) return denied
  const me = await currentUser()
  if (!me) return fail('Unauthorized', 401)

  const body = (await req.json().catch(() => null)) as
    | { username?: unknown; password?: unknown; scopes?: unknown }
    | null
  const username = typeof body?.username === 'string' ? body.username.trim() : ''
  const password = typeof body?.password === 'string' ? body.password : ''
  if (!username || !password) return fail('Username dan password wajib diisi.')

  try {
    const user = createSubUser(username, password, requestedScopes(me, body?.scopes))
    return NextResponse.json({ ok: true, user })
  } catch (err) {
    return fail(errorMessage(err), 400)
  }
}

export async function PATCH(req: Request) {
  const denied = await guard('users')
  if (denied) return denied
  const me = await currentUser()
  if (!me) return fail('Unauthorized', 401)

  const body = (await req.json().catch(() => null)) as
    | { username?: unknown; password?: unknown; scopes?: unknown; disabled?: unknown }
    | null
  const username = typeof body?.username === 'string' ? body.username : ''
  if (!username) return fail('Username wajib diisi.')

  const target = listSubUsers().find((u) => u.username === username)
  if (!target) return fail('Sub-user tidak ditemukan.', 404)
  if (!canManage(me, target.scopes)) return fail('Tidak boleh mengubah user dengan scope lebih tinggi.', 403)

  try {
    const patch: { password?: string; scopes?: string[]; disabled?: boolean } = {}
    if (typeof body?.password === 'string' && body.password) patch.password = body.password
    if (body?.scopes !== undefined) patch.scopes = requestedScopes(me, body.scopes)
    if (typeof body?.disabled === 'boolean') patch.disabled = body.disabled
    const user = updateSubUser(username, patch)
    return NextResponse.json({ ok: true, user })
  } catch (err) {
    return fail(errorMessage(err), 400)
  }
}

export async function DELETE(req: Request) {
  const denied = await guard('users')
  if (denied) return denied
  const me = await currentUser()
  if (!me) return fail('Unauthorized', 401)

  const username = new URL(req.url).searchParams.get('username') ?? ''
  const target = listSubUsers().find((u) => u.username === username)
  if (!target) return fail('Sub-user tidak ditemukan.', 404)
  if (!canManage(me, target.scopes)) return fail('Tidak boleh menghapus user dengan scope lebih tinggi.', 403)

  deleteSubUser(username)
  return NextResponse.json({ ok: true })
}
