import Sqlite from 'better-sqlite3'

export interface DbStats {
  users: number
  commands: number
  top: { command: string; count: number }[]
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
