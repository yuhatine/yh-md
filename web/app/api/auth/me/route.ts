import { NextResponse } from 'next/server'
import { getAuth, getSessionUser } from '@/lib/auth'

export async function GET() {
  const user = await getSessionUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  return NextResponse.json({
    username: user.username,
    role: user.role,
    scopes: user.scopes,
    defaultUsername: getAuth().username
  })
}
