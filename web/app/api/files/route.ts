import { NextResponse } from 'next/server'
import { errorMessage, fail, guard } from '@/lib/api'
import { createFile, deletePath, listDir, makeDir, renamePath } from '@/lib/files'

export async function GET(req: Request) {
  const denied = await guard('files')
  if (denied) return denied
  const path = new URL(req.url).searchParams.get('path') ?? ''
  try {
    return NextResponse.json(await listDir(path))
  } catch (err) {
    return fail(errorMessage(err), 404)
  }
}

export async function POST(req: Request) {
  const denied = await guard('files')
  if (denied) return denied
  const body = (await req.json().catch(() => null)) as
    | { action?: string; path?: string; to?: string }
    | null
  const path = typeof body?.path === 'string' ? body.path : ''
  if (!path) return fail('Path wajib diisi.')

  try {
    switch (body?.action) {
      case 'mkdir':
        await makeDir(path)
        break
      case 'create':
        await createFile(path)
        break
      case 'rename': {
        const to = typeof body.to === 'string' ? body.to : ''
        if (!to) return fail('Path tujuan wajib diisi.')
        await renamePath(path, to)
        break
      }
      case 'delete':
        await deletePath(path)
        break
      default:
        return fail('Aksi tidak dikenal.')
    }
    return NextResponse.json({ ok: true })
  } catch (err) {
    return fail(errorMessage(err), 500)
  }
}
