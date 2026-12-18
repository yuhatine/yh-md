import { exec as execCb } from 'node:child_process'
import { inspect, promisify } from 'node:util'
import type { WAMessage, WASocket } from 'baileys'
import { definePlugin, type Command } from '../core/plugin.js'
import type { Runtime } from '../core/runtime.js'
import { serialize, type Msg } from '../core/serialize.js'

const exec = promisify(execCb)

/** Batas waktu & panjang output supaya bot tidak macet dan pesan tidak kepanjangan. */
const TIMEOUT_MS = 30_000
const MAX_OUTPUT = 3500

type UpsertPayload = { messages: WAMessage[]; type: string }
type ExecHook = (sock: WASocket, rt: Runtime, payload: UpsertPayload) => Promise<void>

/**
 * Hook disimpan di globalThis supaya listener yang sudah terpasang di socket lama
 * tetap menjalankan kode terbaru setelah plugin di-hot-reload.
 */
const G = globalThis as typeof globalThis & {
  __yhExecHook?: ExecHook
  __yhExecBound?: WeakSet<WASocket>
}

function clip(text: string, max = MAX_OUTPUT): string {
  const t = text.trimEnd()
  return t.length <= max ? t : `${t.slice(0, max)}\n… (${t.length - max} karakter dipotong)`
}

function formatOutput(stdout: string, stderr: string, exitCode?: number | null): string {
  const parts: string[] = []
  if (stdout.trim()) parts.push(stdout.trimEnd())
  if (stderr.trim()) parts.push(`[stderr]\n${stderr.trimEnd()}`)
  if (exitCode !== undefined && exitCode !== null && exitCode !== 0) parts.push(`[exit ${exitCode}]`)
  return parts.join('\n') || '(tanpa output)'
}

/** `$ ...` → jalankan perintah di shell host. */
async function runTerminal(cmd: string): Promise<string> {
  try {
    const { stdout, stderr } = await exec(cmd, { timeout: TIMEOUT_MS, maxBuffer: 10 * 1024 * 1024 })
    return formatOutput(stdout, stderr)
  } catch (err) {
    const e = err as { code?: number | string; stdout?: string; stderr?: string; killed?: boolean; message?: string }
    if (e.killed) {
      return `⏱️ Dihentikan setelah ${TIMEOUT_MS / 1000} detik.\n${formatOutput(e.stdout ?? '', e.stderr ?? '')}`
    }
    const out = formatOutput(e.stdout ?? '', e.stderr ?? '', typeof e.code === 'number' ? e.code : null)
    return out === '(tanpa output)' ? (e.message ?? String(err)) : out
  }
}

const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor as new (
  ...params: string[]
) => (...args: unknown[]) => Promise<unknown>

/** `> ...` / `=> ...` → eval JS dengan akses ke socket Baileys. */
async function runBaileys(code: string, sock: WASocket, rt: Runtime, m: Msg, raw: WAMessage): Promise<string> {
  let fn: (...args: unknown[]) => Promise<unknown>
  try {
    // utamakan sebagai ekspresi: `> sock.user` → return (sock.user)
    fn = new AsyncFunction('sock', 'rt', 'm', 'raw', `return (${code})`)
  } catch {
    // fallback: blok statement biasa, mis. `> const x = 1; return x`
    fn = new AsyncFunction('sock', 'rt', 'm', 'raw', code)
  }
  const result = await fn(sock, rt, m, raw)
  if (typeof result === 'string') return result
  if (result === undefined) return '(undefined)'
  return inspect(result, { depth: 2, breakLength: 100, maxArrayLength: 50, maxStringLength: 1000 })
}

async function handleUpsert(sock: WASocket, rt: Runtime, payload: UpsertPayload): Promise<void> {
  if (payload.type !== 'notify' || !rt.enabled) return

  for (const raw of payload.messages) {
    if (!raw?.message) continue
    const m = await serialize(sock, raw)
    if (!m) continue

    const text = m.text.trimStart()
    let kind: 'terminal' | 'baileys' | null = null
    let code = ''
    if (text.startsWith('$')) {
      kind = 'terminal'
      code = text.slice(1).trim()
    } else if (text.startsWith('=>')) {
      kind = 'baileys'
      code = text.slice(2).trim()
    } else if (text.startsWith('>')) {
      kind = 'baileys'
      code = text.slice(1).trim()
    }
    if (!kind) continue

    const isOwner = m.fromMe || rt.config.owners.some((o) => o.number === m.senderNumber)
    if (!isOwner) continue

    if (!code) {
      await m.reply(
        kind === 'terminal'
          ? '📟 Pemakaian: *$ <perintah terminal>*\nContoh: $ ls -la'
          : '🧠 Pemakaian: *> <kode JS>* atau *=> <kode JS>*\nContoh: > sock.user\nVariabel: sock, rt, m, raw'
      )
      continue
    }

    rt.logger.info(`EXEC ${kind === 'terminal' ? '$' : '>'} ${code.slice(0, 80)} ← ${m.senderNumber || m.sender}`)
    try {
      const out = kind === 'terminal' ? await runTerminal(code) : await runBaileys(code, sock, rt, m, raw)
      await m.reply(`*${kind === 'terminal' ? '$' : '>'} ${code.slice(0, 100)}*\n\`\`\`\n${clip(out)}\n\`\`\``)
    } catch (err) {
      const e = err as Error
      await m.reply(`❌ ${clip(e.stack ?? e.message ?? String(err))}`)
    }
  }
}

G.__yhExecHook = handleUpsert

function bindSocket(sock: WASocket, rt: Runtime): void {
  G.__yhExecBound ??= new WeakSet()
  if (G.__yhExecBound.has(sock)) return
  G.__yhExecBound.add(sock)

  sock.ev.on('messages.upsert', (payload) => {
    const hook = G.__yhExecHook
    if (!hook) return
    void hook(sock, rt, payload).catch((err) => rt.logger.error({ err }, 'Plugin exec gagal'))
  })
}

const execHelp: Command = {
  name: 'exec',
  description: 'Bantuan exec: $ terminal, > / => eval Baileys',
  usage: 'exec',
  owner: true,
  async run({ m }) {
    await m.reply(
      [
        '*Exec (khusus owner)*',
        '',
        '• $ <perintah> → jalankan di terminal',
        '• > <kode> → eval JS dengan sock, rt, m, raw',
        '• => <kode> → sama seperti >',
        '',
        'Contoh:',
        '$ ls -la',
        '> sock.user'
      ].join('\n')
    )
  }
}

export default definePlugin({
  commands: [execHelp],
  setup: (sock, rt) => bindSocket(sock, rt)
})
