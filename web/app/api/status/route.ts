import { NextResponse } from 'next/server'
import { guard } from '@/lib/api'
import { getStatus, gitInfo } from '@/lib/bot'

export async function GET() {
  const denied = await guard('dashboard')
  if (denied) return denied
  const [status, git] = await Promise.all([getStatus(), gitInfo()])
  return NextResponse.json({ ...status, git })
}
