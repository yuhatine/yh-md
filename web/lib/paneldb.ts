import { existsSync, mkdirSync, readFileSync, renameSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { randomBytes } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import { DATA_DIR } from './paths'

/** Database panel (akun, sub-user, secret sesi). Satu file SQLite, tidak masuk git. */
export const PANEL_DB_FILE = join(DATA_DIR, 'panel.db')

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS owner (
    id          INTEGER PRIMARY KEY CHECK (id = 1),
    username    TEXT NOT NULL,
    salt        TEXT NOT NULL,
    hash        TEXT NOT NULL,
    updated_at  INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS subusers (
    username    TEXT PRIMARY KEY,
    salt        TEXT NOT NULL,
    hash        TEXT NOT NULL,
    scopes      TEXT NOT NULL DEFAULT '[]',
    disabled    INTEGER NOT NULL DEFAULT 0,
    created_at  INTEGER NOT NULL,
    updated_at  INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS meta (
    key    TEXT PRIMARY KEY,
    value  TEXT NOT NULL
  );
`

interface CountRow {
  n: number
}

let migrated = false

/** Buka database panel (dibuat otomatis beserta skemanya). Selalu tutup dengan db.close(). */
export function panelDb(): DatabaseSync {
  mkdirSync(DATA_DIR, { recursive: true })
  const db = new DatabaseSync(PANEL_DB_FILE)
  db.exec('PRAGMA busy_timeout = 2000;')
  db.exec(SCHEMA)
  if (!migrated) {
    migrateLegacy(db)
    migrated = true
  }
  return db
}

interface LegacyAuth {
  username: string
  salt: string
  hash: string
}

interface LegacyUser extends LegacyAuth {
  scopes?: string[]
  disabled?: boolean
  createdAt?: number
  updatedAt?: number
}

/**
 * Pindahkan data lama (auth.json / users.json / secret) ke SQLite sekali saja,
 * lalu ganti nama file lama menjadi *.migrated agar tidak menimpa data baru.
 */
function migrateLegacy(db: DatabaseSync): void {
  const hasOwner = (db.prepare('SELECT COUNT(*) AS n FROM owner').get() as unknown as CountRow).n > 0
  if (hasOwner) return

  const authFile = join(DATA_DIR, 'auth.json')
  const usersFile = join(DATA_DIR, 'users.json')
  const secretFile = join(DATA_DIR, 'secret')
  if (!existsSync(authFile)) return

  let auth: LegacyAuth
  let users: LegacyUser[] = []
  let secret = ''
  try {
    auth = JSON.parse(readFileSync(authFile, 'utf8')) as LegacyAuth
    if (!auth.username || !auth.salt || !auth.hash) return
    if (existsSync(usersFile)) {
      const parsed = JSON.parse(readFileSync(usersFile, 'utf8')) as { users?: LegacyUser[] }
      users = Array.isArray(parsed.users) ? parsed.users : []
    }
    if (existsSync(secretFile)) secret = readFileSync(secretFile, 'utf8').trim()
  } catch {
    return
  }

  const now = Date.now()
  db.exec('BEGIN')
  try {
    db.prepare('INSERT INTO owner(id, username, salt, hash, updated_at) VALUES(1, ?, ?, ?, ?)').run(
      auth.username,
      auth.salt,
      auth.hash,
      now
    )
    const insert = db.prepare(
      'INSERT OR IGNORE INTO subusers(username, salt, hash, scopes, disabled, created_at, updated_at) VALUES(?, ?, ?, ?, ?, ?, ?)'
    )
    for (const u of users) {
      if (!u?.username || !u.salt || !u.hash) continue
      insert.run(
        u.username,
        u.salt,
        u.hash,
        JSON.stringify(Array.isArray(u.scopes) ? u.scopes : []),
        u.disabled ? 1 : 0,
        u.createdAt ?? now,
        u.updatedAt ?? now
      )
    }
    if (secret) db.prepare("INSERT OR IGNORE INTO meta(key, value) VALUES('session_secret', ?)").run(secret)
    db.exec('COMMIT')
  } catch (err) {
    db.exec('ROLLBACK')
    // Proses lain mungkin sudah lebih dulu memigrasi; kalau owner sudah ada, anggap selesai.
    const owner = db.prepare('SELECT COUNT(*) AS n FROM owner').get() as unknown as CountRow
    if (owner.n > 0) return
    throw err
  }

  for (const file of [authFile, usersFile, secretFile]) {
    if (existsSync(file)) renameSync(file, `${file}.migrated`)
  }
}

/** Secret penanda tangan cookie sesi (disimpan di database, dibuat otomatis). */
export function sessionSecret(): string {
  const db = panelDb()
  try {
    const row = db.prepare("SELECT value FROM meta WHERE key = 'session_secret'").get() as unknown as
      | { value: string }
      | undefined
    if (row?.value) return row.value
    const value = randomBytes(32).toString('hex')
    db.prepare(
      "INSERT INTO meta(key, value) VALUES('session_secret', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value"
    ).run(value)
    return value
  } finally {
    db.close()
  }
}

/** Ringkasan database panel untuk halaman Settings. */
export function panelDbSummary(): { path: string; size: number; mtime: number; owner: string | null; subusers: number } {
  const db = panelDb()
  try {
    const owner =
      (db.prepare('SELECT username FROM owner WHERE id = 1').get() as unknown as { username: string } | undefined)
        ?.username ?? null
    const subusers = (db.prepare('SELECT COUNT(*) AS n FROM subusers').get() as unknown as CountRow).n
    const stat = existsSync(PANEL_DB_FILE) ? statSync(PANEL_DB_FILE) : null
    return { path: PANEL_DB_FILE, size: stat?.size ?? 0, mtime: stat?.mtimeMs ?? 0, owner, subusers }
  } finally {
    db.close()
  }
}
