import Sqlite from 'better-sqlite3'

export interface DbStats {
  users: number
  commands: number
  top: { command: string; count: number }[]
}

/** Satu baris log eksekusi command (dibaca panel web). */
export interface CommandLogEntry {
  ts: number
  /** command yang diketik user (bisa alias) */
  command: string
  /** nama plugin dari file, mis. "basic" */
  plugin: string
  user: string
  chat: string
  isGroup: boolean
  ok: boolean
  ms: number
}

/** Batas baris log yang disimpan; baris tertua dipangkas otomatis. */
export const COMMAND_LOG_LIMIT = 5000

/** Baris outbox: pesan yang diantrekan panel web untuk dikirim sebagai bot. */
export interface OutboxRow {
  id: number
  target: string
  text: string
}

/** Batas riwayat outbox yang disimpan (yang masih pending tidak dipangkas). */
export const OUTBOX_LIMIT = 2000

/** Job admin dari panel web (aksi grup dsb.) yang dieksekusi bot. */
export interface AdminJobRow {
  id: number
  action: string
  params: string
}

/** Batas riwayat job admin yang disimpan (yang masih pending tidak dipangkas). */
export const ADMIN_JOB_LIMIT = 1000

/** Chat yang pernah dilihat bot (nomor, grup, channel) untuk daftar target di panel. */
export interface KnownChat {
  jid: string
  name: string | null
  lastSeen: number
}

/** Database aplikasi (settings, user, statistik command). */
export class AppDatabase {
  readonly raw: Sqlite.Database
  private readonly getSettingStmt: Sqlite.Statement
  private readonly setSettingStmt: Sqlite.Statement
  private readonly delSettingStmt: Sqlite.Statement
  private readonly touchUserStmt: Sqlite.Statement
  private readonly bumpUserStmt: Sqlite.Statement
  private readonly bumpCommandStmt: Sqlite.Statement
  private readonly insertLogStmt: Sqlite.Statement
  private readonly pruneLogStmt: Sqlite.Statement
  private readonly insertOutboxStmt: Sqlite.Statement
  private readonly pendingOutboxStmt: Sqlite.Statement
  private readonly markOutboxStmt: Sqlite.Statement
  private readonly pruneOutboxStmt: Sqlite.Statement
  private readonly insertJobStmt: Sqlite.Statement
  private readonly pendingJobStmt: Sqlite.Statement
  private readonly finishJobStmt: Sqlite.Statement
  private readonly pruneJobStmt: Sqlite.Statement
  private readonly touchChatStmt: Sqlite.Statement
  private readonly listChatsStmt: Sqlite.Statement
  private readonly listUsersStmt: Sqlite.Statement

  constructor(file: string) {
    this.raw = new Sqlite(file)
    this.raw.pragma('journal_mode = WAL')
    this.raw.exec(`
      CREATE TABLE IF NOT EXISTS settings (
        key   TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS users (
        jid        TEXT PRIMARY KEY,
        name       TEXT,
        commands   INTEGER NOT NULL DEFAULT 0,
        first_seen INTEGER NOT NULL,
        last_seen  INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS command_stats (
        command TEXT PRIMARY KEY,
        count   INTEGER NOT NULL DEFAULT 0
      );
      CREATE TABLE IF NOT EXISTS command_log (
        id       INTEGER PRIMARY KEY AUTOINCREMENT,
        ts       INTEGER NOT NULL,
        command  TEXT NOT NULL,
        plugin   TEXT NOT NULL,
        user     TEXT NOT NULL,
        chat     TEXT NOT NULL,
        is_group INTEGER NOT NULL DEFAULT 0,
        ok       INTEGER NOT NULL DEFAULT 1,
        ms       INTEGER NOT NULL DEFAULT 0
      );
      CREATE INDEX IF NOT EXISTS idx_command_log_ts ON command_log(ts);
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
      CREATE TABLE IF NOT EXISTS known_chats (
        jid        TEXT PRIMARY KEY,
        kind       TEXT NOT NULL,
        name       TEXT,
        first_seen INTEGER NOT NULL,
        last_seen  INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_known_chats_kind ON known_chats(kind);
    `)
    this.getSettingStmt = this.raw.prepare('SELECT value FROM settings WHERE key = ?')
    this.setSettingStmt = this.raw.prepare(
      'INSERT INTO settings(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'
    )
    this.delSettingStmt = this.raw.prepare('DELETE FROM settings WHERE key = ?')
    this.touchUserStmt = this.raw.prepare(`
      INSERT INTO users(jid, name, commands, first_seen, last_seen) VALUES(?, ?, 0, ?, ?)
      ON CONFLICT(jid) DO UPDATE SET name = COALESCE(excluded.name, users.name), last_seen = excluded.last_seen
    `)
    this.bumpUserStmt = this.raw.prepare('UPDATE users SET commands = commands + 1 WHERE jid = ?')
    this.bumpCommandStmt = this.raw.prepare(`
      INSERT INTO command_stats(command, count) VALUES(?, 1)
      ON CONFLICT(command) DO UPDATE SET count = count + 1
    `)
    this.insertLogStmt = this.raw.prepare(
      'INSERT INTO command_log(ts, command, plugin, user, chat, is_group, ok, ms) VALUES(?, ?, ?, ?, ?, ?, ?, ?)'
    )
    this.pruneLogStmt = this.raw.prepare(
      'DELETE FROM command_log WHERE id <= (SELECT MAX(id) FROM command_log) - ?'
    )
    this.insertOutboxStmt = this.raw.prepare('INSERT INTO outbox(ts, target, text) VALUES(?, ?, ?)')
    this.pendingOutboxStmt = this.raw.prepare(
      "SELECT id, target, text FROM outbox WHERE status = 'pending' ORDER BY id LIMIT ?"
    )
    this.markOutboxStmt = this.raw.prepare('UPDATE outbox SET status = ?, sent_at = ?, error = ? WHERE id = ?')
    this.pruneOutboxStmt = this.raw.prepare(
      "DELETE FROM outbox WHERE status != 'pending' AND id <= (SELECT MAX(id) FROM outbox) - ?"
    )
    this.insertJobStmt = this.raw.prepare('INSERT INTO admin_jobs(ts, action, params) VALUES(?, ?, ?)')
    this.pendingJobStmt = this.raw.prepare(
      "SELECT id, action, params FROM admin_jobs WHERE status = 'pending' ORDER BY id LIMIT ?"
    )
    this.finishJobStmt = this.raw.prepare(
      'UPDATE admin_jobs SET status = ?, result = ?, error = ?, done_at = ? WHERE id = ?'
    )
    this.pruneJobStmt = this.raw.prepare(
      "DELETE FROM admin_jobs WHERE status != 'pending' AND id <= (SELECT MAX(id) FROM admin_jobs) - ?"
    )
    this.touchChatStmt = this.raw.prepare(`
      INSERT INTO known_chats(jid, kind, name, first_seen, last_seen) VALUES(?, ?, ?, ?, ?)
      ON CONFLICT(jid) DO UPDATE SET kind = excluded.kind,
        name = COALESCE(excluded.name, known_chats.name), last_seen = excluded.last_seen
    `)
    this.listChatsStmt = this.raw.prepare(
      'SELECT jid, name, last_seen FROM known_chats WHERE kind = ? ORDER BY last_seen DESC LIMIT ?'
    )
    this.listUsersStmt = this.raw.prepare(
      "SELECT jid, name FROM users WHERE jid LIKE '%@s.whatsapp.net' ORDER BY last_seen DESC LIMIT ?"
    )
  }

  getSetting(key: string): string | null {
    const row = this.getSettingStmt.get(key) as { value: string } | undefined
    return row?.value ?? null
  }

  setSetting(key: string, value: string): void {
    this.setSettingStmt.run(key, value)
  }

  deleteSetting(key: string): void {
    this.delSettingStmt.run(key)
  }

  touchUser(jid: string, name?: string | null): void {
    const now = Date.now()
    this.touchUserStmt.run(jid, name ?? null, now, now)
  }

  recordCommand(jid: string, command: string): void {
    this.bumpUserStmt.run(jid)
    this.bumpCommandStmt.run(command)
  }

  /** Catat satu eksekusi command ke command_log (dipangkas ke COMMAND_LOG_LIMIT baris). */
  logCommand(e: CommandLogEntry): void {
    this.insertLogStmt.run(e.ts, e.command, e.plugin, e.user, e.chat, e.isGroup ? 1 : 0, e.ok ? 1 : 0, e.ms)
    this.pruneLogStmt.run(COMMAND_LOG_LIMIT)
  }

  /** Antrekan pesan keluar (dikirim oleh bot lewat socket-nya). */
  enqueueMessage(target: string, text: string): number {
    const info = this.insertOutboxStmt.run(Date.now(), target, text)
    this.pruneOutboxStmt.run(OUTBOX_LIMIT)
    return Number(info.lastInsertRowid)
  }

  pendingMessages(limit = 10): OutboxRow[] {
    return this.pendingOutboxStmt.all(limit) as OutboxRow[]
  }

  markMessage(id: number, status: 'sent' | 'failed', error?: string | null): void {
    this.markOutboxStmt.run(status, Date.now(), error ?? null, id)
  }

  /** Catat chat yang dilihat bot (dipakai untuk daftar target kirim pesan di panel). */
  touchChat(jid: string, name?: string | null): void {
    const kind = jid.endsWith('@g.us')
      ? 'group'
      : jid.endsWith('@newsletter')
        ? 'channel'
        : jid.endsWith('@s.whatsapp.net') || jid.endsWith('@lid')
          ? 'user'
          : 'other'
    const now = Date.now()
    this.touchChatStmt.run(jid, kind, name ?? null, now, now)
  }

  listChats(kind: 'user' | 'group' | 'channel', limit = 500): KnownChat[] {
    return this.listChatsStmt.all(kind, limit) as KnownChat[]
  }

  /** Nomor yang pernah berinteraksi (dari tabel users) sebagai pelengkap known_chats. */
  listUserContacts(limit = 500): { jid: string; name: string | null }[] {
    return this.listUsersStmt.all(limit) as { jid: string; name: string | null }[]
  }

  /** Antrekan job admin (dibaca & dieksekusi bot). */
  enqueueAdminJob(action: string, params: Record<string, unknown> = {}): number {
    const info = this.insertJobStmt.run(Date.now(), action, JSON.stringify(params))
    this.pruneJobStmt.run(ADMIN_JOB_LIMIT)
    return Number(info.lastInsertRowid)
  }

  pendingAdminJobs(limit = 5): AdminJobRow[] {
    return this.pendingJobStmt.all(limit) as AdminJobRow[]
  }

  finishAdminJob(id: number, status: 'done' | 'failed', result?: string | null, error?: string | null): void {
    this.finishJobStmt.run(status, result ?? null, error ?? null, Date.now(), id)
  }

  stats(): DbStats {
    const users = (this.raw.prepare('SELECT COUNT(*) AS n FROM users').get() as { n: number }).n
    const commands = (this.raw.prepare('SELECT COALESCE(SUM(count), 0) AS n FROM command_stats').get() as { n: number }).n
    const top = this.raw
      .prepare('SELECT command, count FROM command_stats ORDER BY count DESC LIMIT 3')
      .all() as { command: string; count: number }[]
    return { users, commands, top }
  }

  close(): void {
    this.raw.close()
  }
}
