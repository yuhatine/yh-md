import { mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { dirname, isAbsolute, join, relative, resolve } from 'node:path'
import { PROJECT_ROOT } from './paths'
import type { Entry, FileContent } from './types'

const MAX_READ = 2 * 1024 * 1024

/** Path relatif terhadap root proyek; menolak path yang keluar dari root. */
export function resolveInRoot(input?: string | null): string {
  const clean = (input ?? '').replace(/^[/\\]+/, '')
  const abs = resolve(PROJECT_ROOT, clean || '.')
  const rel = relative(PROJECT_ROOT, abs)
  if (rel.startsWith('..') || isAbsolute(rel)) throw new Error('Path di luar project root')
  return abs
}

export async function listDir(relPath?: string | null): Promise<{ path: string; entries: Entry[] }> {
  const abs = resolveInRoot(relPath)
  const items = await readdir(abs, { withFileTypes: true })
  const entries: Entry[] = []
  for (const d of items) {
    const p = join(abs, d.name)
    const s = await stat(p).catch(() => null)
    entries.push({
      name: d.name,
      path: relative(PROJECT_ROOT, p),
      type: d.isDirectory() ? 'dir' : d.isFile() ? 'file' : 'other',
      size: s?.size ?? 0,
      mtime: s?.mtimeMs ?? 0
    })
  }
  entries.sort((a, b) =>
    a.type === b.type ? a.name.localeCompare(b.name) : a.type === 'dir' ? -1 : b.type === 'dir' ? 1 : 0
  )
  return { path: relative(PROJECT_ROOT, abs), entries }
}

export async function readTextFile(relPath: string): Promise<FileContent> {
  const abs = resolveInRoot(relPath)
  const s = await stat(abs)
  if (!s.isFile()) throw new Error('Bukan file')
  if (s.size > MAX_READ) throw new Error(`File terlalu besar (${s.size} byte, maks ${MAX_READ})`)
  const buf = await readFile(abs)
  const binary = buf.includes(0)
  return {
    path: relPath,
    size: s.size,
    mtime: s.mtimeMs,
    binary,
    content: binary ? '' : buf.toString('utf8')
  }
}

export async function writeTextFile(relPath: string, content: string): Promise<void> {
  const abs = resolveInRoot(relPath)
  await mkdir(dirname(abs), { recursive: true })
  await writeFile(abs, content, 'utf8')
}

export async function createFile(relPath: string): Promise<void> {
  const abs = resolveInRoot(relPath)
  await mkdir(dirname(abs), { recursive: true })
  await writeFile(abs, '', { flag: 'wx' })
}

export async function makeDir(relPath: string): Promise<void> {
  await mkdir(resolveInRoot(relPath), { recursive: true })
}

export async function renamePath(from: string, to: string): Promise<void> {
  const src = resolveInRoot(from)
  const dest = resolveInRoot(to)
  await mkdir(dirname(dest), { recursive: true })
  await rename(src, dest)
}

export async function deletePath(relPath: string): Promise<void> {
  const abs = resolveInRoot(relPath)
  if (abs === PROJECT_ROOT) throw new Error('Tidak bisa menghapus root proyek')
  await rm(abs, { recursive: true, force: false })
}
