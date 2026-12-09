/**
 * Salin aset runtime Monaco ke public/ supaya editor jalan tanpa CDN
 * (loader Monaco default mengambil file dari jsdelivr).
 */
import { cpSync, existsSync, mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const src = join(root, 'node_modules', 'monaco-editor', 'min', 'vs')
const dest = join(root, 'public', 'monaco', 'vs')

if (!existsSync(src)) {
  console.warn('[copy-monaco] monaco-editor belum terpasang, lewati.')
  process.exit(0)
}

mkdirSync(dirname(dest), { recursive: true })
cpSync(src, dest, { recursive: true })
console.log('[copy-monaco] aset Monaco disalin ke public/monaco/vs')
