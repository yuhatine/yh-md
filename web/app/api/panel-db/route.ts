import { copyFileSync, existsSync, mkdtempSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { DatabaseSync } from 'node:sqlite'
import { NextResponse } from 'next/server'
import { currentUser, errorMessage, fail, guard } from '@/lib/api'
import { PANEL_DB_FILE, panelDb, panelDbSummary } from '@/lib/paneldb'

/** Hanya owner: file ini berisi hash password & secret sesi seluruh panel. */
async function ownerOnly(): Promise<NextResponse | null> {
  const denied = await guard('settings')
  if (denied) return denied
  const me = await currentUser()
  if (!me || me.role !== 'owner') return fail('Hanya owner yang bisa mengakses database panel.', 403)
  return null
}

/** GET: info database, atau unduh file .db dengan ?download=1. */
export async function GET(req: Request) {
  const denied = await ownerOnly()
  if (denied) return denied

  const download = new URL(req.url).searchParams.get('download') === '1'
  if (!download) {
    try {
      return NextResponse.json(panelDbSummary())
    } catch (err) {
      return fail(errorMessage(err), 500)
    }
  }

  const dir = mkdtempSync(join(tmpdir(), 'yhmd-panel-export-'))
  const target = join(dir, 'panel.db')
  try {
    const db = panelDb()
    try {
      // VACUUM INTO = salinan konsisten & ringkas walau database sedang dipakai.
      db.exec(`VACUUM INTO '${target.replace(/'/g, "''")}'`)
    } finally {
      db.close()
    }
    const data = readFileSync(target)
    const stamp = new Date().toISOString().slice(0, 19).replace(/[-:]/g, '').replace('T', '-')
    return new NextResponse(new Uint8Array(data), {
      headers: {
        'content-type': 'application/x-sqlite3',
        'content-disposition': `attachment; filename="panel-${stamp}.db"`,
        'content-length': String(data.length),
        'cache-control': 'no-store'
      }
    })
  } catch (err) {
    return fail(errorMessage(err), 500)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

/** POST: impor file .db (multipart field "file"), ganti database panel saat ini. */
export async function POST(req: Request) {
  const denied = await ownerOnly()
  if (denied) return denied

  const form = await req.formData().catch(() => null)
  const file = form?.get('file')
  if (!(file instanceof File)) return fail('File .db wajib diunggah (field "file").')
  if (file.size === 0) return fail('File kosong.')
  if (file.size > 20 * 1024 * 1024) return fail('Ukuran maksimal 20 MB.')

  const buf = Buffer.from(await file.arrayBuffer())
  if (buf.length < 16 || buf.subarray(0, 16).toString('latin1') !== 'SQLite format 3\u0000') {
    return fail('Bukan file SQLite yang valid.')
  }

  const staging = `${PANEL_DB_FILE}.import-${Date.now()}`
  try {
    writeFileSync(staging, buf, { mode: 0o600 })

    // Validasi isi sebelum menimpa database aktif.
    const check = new DatabaseSync(staging, { readOnly: true })
    try {
      const hasOwner = check.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'owner'").get()
      const hasMeta = check.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'meta'").get()
      if (!hasOwner || !hasMeta) return fail('Bukan database panel Yh-MD (tabel owner/meta tidak ditemukan).')
      const integrity = check.prepare('PRAGMA integrity_check').get() as unknown as { integrity_check: string }
      if (integrity.integrity_check !== 'ok') return fail(`File .db rusak: ${integrity.integrity_check}`)
      const owner = check.prepare('SELECT username FROM owner WHERE id = 1').get() as unknown as
        | { username: string }
        | undefined
      if (!owner) return fail('Database panel tidak berisi akun owner.')
    } finally {
      check.close()
    }

    let backup: string | null = null
    if (existsSync(PANEL_DB_FILE)) {
      backup = `${PANEL_DB_FILE}.pre-import`
      copyFileSync(PANEL_DB_FILE, backup)
    }
    // Bersihkan sisa WAL/SHM database lama agar tidak menempel ke file baru.
    for (const suffix of ['-wal', '-shm']) {
      if (existsSync(`${PANEL_DB_FILE}${suffix}`)) rmSync(`${PANEL_DB_FILE}${suffix}`, { force: true })
    }
    renameSync(staging, PANEL_DB_FILE)

    return NextResponse.json({
      ok: true,
      message: 'Database panel diimpor. Silakan login ulang.',
      backup,
      size: statSync(PANEL_DB_FILE).size
    })
  } catch (err) {
    return fail(errorMessage(err), 500)
  } finally {
    if (existsSync(staging)) rmSync(staging, { force: true })
  }
}
