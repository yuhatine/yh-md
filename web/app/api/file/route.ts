import { NextResponse } from 'next/server'
import { errorMessage, fail, guard } from '@/lib/api'
import { deletePath, readTextFile, writeTextFile } from '@/lib/files'

export async function GET(req: Request) {
  const denied = await guard('files')
  if (denied) return denied
  const path = new URL(req.url).searchParams.get('path') ?? ''
  if (!path) return fail('Path wajib diisi.')
  try {
    return NextResponse.json(await readTextFile(path))
  } catch (err) {
    return fail(errorMessage(err), 404)
  }
}

export async function PUT(req: Request) {
  const denied = await guard('files')
  if (denied) return denied
  const body = (await req.json().catch(() => null)) as { path?: unknown; content?: unknown } | null
  const path = typeof body?.path === 'string' ? body.path : ''
  const content = typeof body?.content === 'string' ? body.content : null
  if (!path || content === null) return fail('Path dan content wajib diisi.')
  try {
    await writeTextFile(path, content)
    return NextResponse.json({ ok: true })
  } catch (err) {
    return fail(errorMessage(err), 500)
  }
}

export async function DELETE(req: Request) {
  const denied = await guard('files')
  if (denied) return denied
  const path = new URL(req.url).searchParams.get('path') ?? ''
  if (!path) return fail('Path wajib diisi.')
  try {
    await deletePath(path)
    return NextResponse.json({ ok: true })
  } catch (err) {
    return fail(errorMessage(err), 500)
  }
}
