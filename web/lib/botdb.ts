import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { PROJECT_ROOT } from './paths'
import type { AdminJob, LogEntry, LogsData, MessageTargets, OutboxEntry } from './types'

/** Lokasi database bot (default sama dengan paths.database di yhmd.config.ts). */
export function botDbPath(): string {
  return process.env.YHMD_DB_FILE ?? join(PROJECT_ROOT, 'data', 'yhmd.db')
}

function openDb(readOnly: boolean): DatabaseSync | null {
  const path = botDbPath()
  if (!existsSync(path)) return null
  const db = new DatabaseSync(path, { readOnly })
  db.exec(readOnly ? 'PRAGMA busy_timeout = 1500; PRAGMA query_only = ON;' : 'PRAGMA busy_timeout = 1500;')
  return db
}

interface CountRow {
  n: number
}
interface NamedCount {
  command?: string
  plugin?: string
  count: number
}
interface RawLogRow {
  id: number
  ts: number
  command: string
  plugin: string
  user: string
  chat: string
  is_group: number
  ok: number
  ms: number
}

/** Baca log penggunaan command dari database bot (read-only, aman saat bot berjalan). */
export function readLogs(limit = 100, q = ''): LogsData {
  const dbPath = botDbPath()
  const result: LogsData = {
    dbPath,
    hasLog: false,
    entries: [],
    totalLogged: 0,
    today: 0,
    topCommands: [],
    topPlugins: [],
    allTime: { commands: 0, users: 0, top: [] }
  }

  const db = openDb(true)
  if (!db) return result

  try {
    // statistik historis selalu ada sejak awal
    const commands = (db.prepare('SELECT COALESCE(SUM(count), 0) AS n FROM command_stats').get() as unknown as CountRow).n
    const users = (db.prepare('SELECT COUNT(*) AS n FROM users').get() as unknown as CountRow).n
    const top = db
      .prepare('SELECT command, count FROM command_stats ORDER BY count DESC LIMIT 5')
      .all() as unknown as NamedCount[]
    result.allTime = { commands, users, top: top.map((t) => ({ command: t.command ?? '', count: t.count })) }

    const hasTable = db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'command_log'")
      .get()
    if (!hasTable) return result
    result.hasLog = true

    result.totalLogged = (db.prepare('SELECT COUNT(*) AS n FROM command_log').get() as unknown as CountRow).n

    const midnight = new Date()
    midnight.setHours(0, 0, 0, 0)
    result.today = (
      db.prepare('SELECT COUNT(*) AS n FROM command_log WHERE ts >= ?').get(midnight.getTime()) as unknown as CountRow
    ).n

    const like = `%${q}%`
    const rows = db
      .prepare(
        `SELECT id, ts, command, plugin, user, chat, is_group, ok, ms
         FROM command_log
         WHERE (? = '' OR command LIKE ? OR plugin LIKE ? OR user LIKE ?)
         ORDER BY id DESC LIMIT ?`
      )
      .all(q ? 1 : 0, like, like, like, limit) as unknown as RawLogRow[]
    result.entries = rows.map(
      (r): LogEntry => ({
        id: r.id,
        ts: r.ts,
        command: r.command,
        plugin: r.plugin,
        user: r.user,
        chat: r.chat,
        isGroup: Boolean(r.is_group),
        ok: Boolean(r.ok),
        ms: r.ms
      })
    )

    result.topCommands = (
      db
        .prepare('SELECT command, COUNT(*) AS count FROM command_log GROUP BY command ORDER BY count DESC LIMIT 6')
        .all() as unknown as NamedCount[]
    ).map((r) => ({ command: r.command ?? '', count: r.count }))

    result.topPlugins = (
      db
        .prepare('SELECT plugin, COUNT(*) AS count FROM command_log GROUP BY plugin ORDER BY count DESC LIMIT 6')
        .all() as unknown as NamedCount[]
    ).map((r) => ({ plugin: r.plugin ?? '', count: r.count }))

    return result
  } finally {
    db.close()
  }
}

/** Skema outbox (idempotent; sama dengan yang dibuat bot, aman walau bot belum restart). */
const OUTBOX_SCHEMA = `
  CREATE TABLE IF NOT EXISTS outbox (
    id      INTEGER PRIMARY KEY AUTOINCREMENT,
    ts      INTEGER NOT NULL,
    target  TEXT NOT NULL,
    text    TEXT NOT NULL,
    status  TEXT NOT NULL DEFAULT 'pending',
    sent_at INTEGER,
    error   TEXT
  );
  CREATE INDEX IF NOT EXISTS idx_outbox_status ON outbox(status);
`

/** Antrekan pesan untuk dikirim bot; mengembalikan id baris outbox. */
export function enqueueMessages(targets: string[], text: string): number[] {
  const db = openDb(false)
  if (!db) throw new Error(`Database bot tidak ditemukan di ${botDbPath()}`)
  try {
    db.exec(OUTBOX_SCHEMA)
    const stmt = db.prepare('INSERT INTO outbox(ts, target, text) VALUES(?, ?, ?)')
    const ids: number[] = []
    for (const target of targets) {
      const info = stmt.run(Date.now(), target, text)
      ids.push(Number(info.lastInsertRowid))
    }
    return ids
  } finally {
    db.close()
  }
}

interface RawOutboxRow {
  id: number
  ts: number
  target: string
  text: string
  status: string
  sent_at: number | null
  error: string | null
}

/** Riwayat pesan keluar terbaru. */
export function listOutbox(limit = 50): OutboxEntry[] {
  const db = openDb(true)
  if (!db) return []
  try {
    const hasTable = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'outbox'").get()
    if (!hasTable) return []
    const rows = db
      .prepare('SELECT id, ts, target, text, status, sent_at, error FROM outbox ORDER BY id DESC LIMIT ?')
      .all(limit) as unknown as RawOutboxRow[]
    return rows.map((r) => ({
      id: r.id,
      ts: r.ts,
      target: r.target,
      text: r.text,
      status: r.status === 'sent' || r.status === 'failed' ? r.status : 'pending',
      sentAt: r.sent_at,
      error: r.error
    }))
  } finally {
    db.close()
  }
}

/** Skema admin_jobs (idempotent; sama dengan yang dibuat bot). */
const ADMIN_SCHEMA = `
  CREATE TABLE IF NOT EXISTS admin_jobs (
    id      INTEGER PRIMARY KEY AUTOINCREMENT,
    ts      INTEGER NOT NULL,
    action  TEXT NOT NULL,
    params  TEXT NOT NULL DEFAULT '{}',
    status  TEXT NOT NULL DEFAULT 'pending',
    result  TEXT,
    error   TEXT,
    done_at INTEGER
  );
  CREATE INDEX IF NOT EXISTS idx_admin_jobs_status ON admin_jobs(status);
`

/** Baca satu nilai settings bot (mode, limit, ban, ...). */
export function readSetting(key: string): string | null {
  const db = openDb(true)
  if (!db) return null
  try {
    const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key) as { value: string } | undefined
    return row?.value ?? null
  } finally {
    db.close()
  }
}

/** Skema settings minimal (idempotent; tabel asli dibuat bot). */
const SETTINGS_SCHEMA = `
  CREATE TABLE IF NOT EXISTS settings (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
`

/** Semua settings dengan prefix tertentu (mis. "ban:user:"). */
export function listSettings(prefix: string): { key: string; value: string }[] {
  const db = openDb(true)
  if (!db) return []
  try {
    const hasTable = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'settings'").get()
    if (!hasTable) return []
    return db
      .prepare('SELECT key, value FROM settings WHERE key LIKE ? ORDER BY key')
      .all(`${prefix}%`) as unknown as { key: string; value: string }[]
  } finally {
    db.close()
  }
}

/** Tulis/hapus settings bot (value null = hapus). */
export function writeSetting(key: string, value: string | null): void {
  const db = openDb(false)
  if (!db) throw new Error(`Database bot tidak ditemukan di ${botDbPath()}`)
  try {
    db.exec(SETTINGS_SCHEMA)
    if (value === null) db.prepare('DELETE FROM settings WHERE key = ?').run(key)
    else
      db.prepare(
        'INSERT INTO settings(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'
      ).run(key, value)
  } finally {
    db.close()
  }
}

/** Antrekan job admin untuk dieksekusi bot. */
export function enqueueAdminJob(action: string, params: Record<string, unknown>): number {
  const db = openDb(false)
  if (!db) throw new Error(`Database bot tidak ditemukan di ${botDbPath()}`)
  try {
    db.exec(ADMIN_SCHEMA)
    const info = db
      .prepare('INSERT INTO admin_jobs(ts, action, params) VALUES(?, ?, ?)')
      .run(Date.now(), action, JSON.stringify(params))
    return Number(info.lastInsertRowid)
  } finally {
    db.close()
  }
}

interface RawJobRow {
  id: number
  ts: number
  action: string
  params: string
  status: string
  result: string | null
  error: string | null
  done_at: number | null
}

/** Riwayat job admin terbaru. */
export function listAdminJobs(limit = 50): AdminJob[] {
  const db = openDb(true)
  if (!db) return []
  try {
    const hasTable = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'admin_jobs'").get()
    if (!hasTable) return []
    const rows = db
      .prepare('SELECT id, ts, action, params, status, result, error, done_at FROM admin_jobs ORDER BY id DESC LIMIT ?')
      .all(limit) as unknown as RawJobRow[]
    return rows.map((r) => {
      let params: AdminJob['params'] = {}
      try {
        params = JSON.parse(r.params) as AdminJob['params']
      } catch {
        params = {}
      }
      return {
        id: r.id,
        ts: r.ts,
        action: r.action,
        params,
        status: r.status === 'done' || r.status === 'failed' ? r.status : 'pending',
        result: r.result,
        error: r.error,
        doneAt: r.done_at
      }
    })
  } finally {
    db.close()
  }
}

/** Target kirim pesan terakhir (hasil job `list_targets`); null jika belum pernah dimuat. */
export function listMessageTargets(): MessageTargets | null {
  const job = listAdminJobs(100).find((j) => j.action === 'list_targets' && j.status === 'done' && j.result)
  if (!job?.result) return null
  try {
    const parsed = JSON.parse(job.result) as Partial<MessageTargets>
    return {
      numbers: parsed.numbers ?? [],
      groups: parsed.groups ?? [],
      channels: parsed.channels ?? [],
      updatedAt: parsed.updatedAt ?? job.doneAt ?? job.ts
    }
  } catch {
    return null
  }
}
