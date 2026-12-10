import fs from 'node:fs/promises'
import path from 'node:path'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { PROJECT_ROOT } from './paths'

const exec = promisify(execFile)

/** File konfigurasi utama bot. */
export const CONFIG_FILE = path.join(PROJECT_ROOT, 'yhmd.config.ts')

/** Baca isi yhmd.config.ts. */
export async function readBotConfig(): Promise<string> {
  return fs.readFile(CONFIG_FILE, 'utf8')
}

export interface ConfigCheck {
  ok: boolean
  output: string
}

/** Validasi isi config dengan TypeScript (tanpa menulis file). */
export async function checkConfig(content: string): Promise<ConfigCheck> {
  const tmp = path.join(PROJECT_ROOT, `.yhmd.config.check-${process.pid}-${Date.now()}.ts`)
  await fs.writeFile(tmp, content, 'utf8')
  try {
    await exec(path.join(PROJECT_ROOT, 'node_modules', '.bin', 'tsc'), ['--noEmit', '--skipLibCheck', tmp], {
      cwd: PROJECT_ROOT,
      timeout: 60_000,
      maxBuffer: 4 * 1024 * 1024
    })
    return { ok: true, output: 'Config valid (TypeScript check lolos).' }
  } catch (err) {
    const e = err as { stdout?: string; stderr?: string; message?: string }
    return { ok: false, output: (e.stdout || e.stderr || e.message || 'Check gagal').slice(0, 4000) }
  } finally {
    await fs.rm(tmp, { force: true }).catch(() => undefined)
  }
}

/** Simpan config (dengan backup .bak) setelah validasi. */
export async function saveBotConfig(content: string): Promise<ConfigCheck> {
  if (!content.trim()) throw new Error('Config tidak boleh kosong.')
  if (!content.includes('defineConfig')) throw new Error("Config harus memakai defineConfig dari './src/core/define-config.js'.")
  const check = await checkConfig(content)
  if (!check.ok) return check
  const previous = await fs.readFile(CONFIG_FILE, 'utf8').catch(() => '')
  if (previous) await fs.writeFile(`${CONFIG_FILE}.bak`, previous, 'utf8')
  await fs.writeFile(CONFIG_FILE, content, 'utf8')
  return check
}

/** Kembalikan config dari backup terakhir. */
export async function restoreBotConfig(): Promise<void> {
  const bak = `${CONFIG_FILE}.bak`
  const content = await fs.readFile(bak, 'utf8').catch(() => null)
  if (content === null) throw new Error('Backup config tidak ditemukan.')
  await fs.writeFile(CONFIG_FILE, content, 'utf8')
}
