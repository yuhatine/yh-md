import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { PROJECT_ROOT, TMUX_SESSION } from './paths'
import type { BotStatus, GitInfo, ProcInfo } from './types'

const exec = promisify(execFile)

interface ExecResult {
  ok: boolean
  stdout: string
  stderr: string
}

async function cmd(file: string, args: string[], cwd?: string): Promise<ExecResult> {
  try {
    const { stdout, stderr } = await exec(file, args, { cwd, maxBuffer: 4 * 1024 * 1024 })
    return { ok: true, stdout, stderr }
  } catch (err) {
    const e = err as { stdout?: string; stderr?: string; message?: string }
    return { ok: false, stdout: e.stdout ?? '', stderr: e.stderr ?? e.message ?? 'gagal' }
  }
}

const tmux = (args: string[]) => cmd('tmux', args)

export async function isRunning(): Promise<boolean> {
  return (await tmux(['has-session', '-t', TMUX_SESSION])).ok
}

export async function panePid(): Promise<number | null> {
  const r = await tmux(['list-panes', '-t', TMUX_SESSION, '-F', '#{pane_pid}'])
  if (!r.ok) return null
  const pid = Number(r.stdout.trim().split('\n')[0])
  return Number.isFinite(pid) && pid > 0 ? pid : null
}

/** Semua proses turunan dari pane tmux bot. */
export async function processTree(): Promise<ProcInfo[]> {
  const root = await panePid()
  if (!root) return []
  const { stdout } = await exec('ps', ['-eo', 'pid=,ppid=,etime=,args='], { maxBuffer: 4 * 1024 * 1024 })
  const all: ProcInfo[] = []
  for (const line of stdout.split('\n')) {
    const match = line.trim().match(/^(\d+)\s+(\d+)\s+(\S+)\s+(.*)$/)
    if (match) all.push({ pid: Number(match[1]), ppid: Number(match[2]), etime: match[3]!, args: match[4]! })
  }
  const keep = new Set([root])
  let added = true
  while (added) {
    added = false
    for (const p of all) {
      if (keep.has(p.ppid) && !keep.has(p.pid)) {
        keep.add(p.pid)
        added = true
      }
    }
  }
  return all.filter((p) => keep.has(p.pid))
}

export async function getStatus(): Promise<BotStatus> {
  const running = await isRunning()
  return {
    running,
    session: TMUX_SESSION,
    panePid: running ? await panePid() : null,
    processes: running ? await processTree() : [],
    projectRoot: PROJECT_ROOT
  }
}

export async function startBot(): Promise<string> {
  if (await isRunning()) throw new Error(`Bot sudah berjalan di tmux:${TMUX_SESSION}`)
  const r = await tmux(['new-session', '-d', '-s', TMUX_SESSION, '-c', PROJECT_ROOT, 'npm run start'])
  if (!r.ok) throw new Error(r.stderr.trim() || 'Gagal menjalankan tmux')
  return `Bot dijalankan di tmux:${TMUX_SESSION}`
}

export async function stopBot(): Promise<string> {
  if (!(await isRunning())) throw new Error(`Bot tidak berjalan di tmux:${TMUX_SESSION}`)
  const r = await tmux(['kill-session', '-t', TMUX_SESSION])
  if (!r.ok) throw new Error(r.stderr.trim() || 'Gagal menghentikan tmux')
  return `Sesi tmux:${TMUX_SESSION} dihentikan`
}

export async function restartBot(): Promise<string> {
  if (await isRunning()) {
    await stopBot()
    await new Promise((r) => setTimeout(r, 800))
  }
  return startBot()
}

/** Kill hanya boleh PID di dalam pohon proses bot, bukan proses sembarang. */
export async function killProcess(pid: number): Promise<string> {
  if (!Number.isInteger(pid) || pid <= 1) throw new Error('PID tidak valid')
  const tree = await processTree()
  if (!tree.some((p) => p.pid === pid)) throw new Error(`PID ${pid} bukan bagian dari proses bot`)
  process.kill(pid, 'SIGKILL')
  return `PID ${pid} di-kill`
}

/** Snapshot layar tmux (tanpa escape sequence, trailing space dibuang). */
export async function capturePane(): Promise<string> {
  const r = await tmux(['capture-pane', '-p', '-J', '-t', TMUX_SESSION])
  if (!r.ok) return ''
  return r.stdout
    .split('\n')
    .map((l) => l.replace(/\s+$/, ''))
    .join('\n')
    .replace(/\n+$/, '')
}

const KEY_MAP: Record<string, string[]> = {
  '\r': ['Enter'],
  '\n': ['Enter'],
  '\t': ['Tab'],
  '\u007f': ['BSpace'],
  '\u0003': ['C-c'],
  '\u0004': ['C-d'],
  '\u001a': ['C-z'],
  '\u001b[A': ['Up'],
  '\u001b[B': ['Down'],
  '\u001b[C': ['Right'],
  '\u001b[D': ['Left'],
  '\u001b[H': ['Home'],
  '\u001b[F': ['End'],
  '\u001b[3~': ['DC'],
  '\u001b': ['Escape']
}

/** Kirim input xterm ke pane tmux (tombol khusus dipetakan, teks dikirim literal). */
export async function sendInput(data: string): Promise<void> {
  if (!data) return
  const keys = KEY_MAP[data]
  if (keys) {
    await tmux(['send-keys', '-t', TMUX_SESSION, ...keys])
    return
  }
  await tmux(['send-keys', '-t', TMUX_SESSION, '-l', data])
}

export async function gitInfo(): Promise<GitInfo> {
  const [branch, status, log] = await Promise.all([
    cmd('git', ['-C', PROJECT_ROOT, 'rev-parse', '--abbrev-ref', 'HEAD']),
    cmd('git', ['-C', PROJECT_ROOT, 'status', '--short']),
    cmd('git', ['-C', PROJECT_ROOT, 'log', '-5', '--oneline'])
  ])
  return {
    branch: branch.ok ? branch.stdout.trim() : '-',
    changes: status.ok ? status.stdout.trim().split('\n').filter(Boolean) : [],
    log: log.ok ? log.stdout.trim().split('\n').filter(Boolean) : []
  }
}
