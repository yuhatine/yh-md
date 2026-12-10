import { createHmac, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto'
import { cookies } from 'next/headers'
import { panelDb, sessionSecret } from './paneldb'
import { cleanScopes, SCOPE_KEYS } from './scopes'

export const SESSION_COOKIE = 'yhmd_session'
export const SESSION_MAX_AGE = 60 * 60 * 24 * 7 // 7 hari

/** Panjang minimal password baru (password awal owner dari ENV tidak dipaksa). */
export const MIN_PASSWORD_LENGTH = 8

/** Parameter scrypt saat ini. Hash lama tanpa parameter tetap bisa diverifikasi. */
const SCRYPT_N = 1 << 16
const SCRYPT_R = 8
const SCRYPT_P = 1
const SCRYPT_MAXMEM = 256 * 1024 * 1024
const HASH_KEYLEN = 64
const SALT_BYTES = 32
const HASH_TAG = 'scrypt'


interface OwnerRow {
  username: string
  salt: string
  hash: string
}

interface SubUserRow {
  username: string
  salt: string
  hash: string
  scopes: string
  disabled: number
  created_at: number
  updated_at: number
}

/** Info sub-user yang aman dikirim ke client (tanpa hash). */
export interface SubUser {
  username: string
  scopes: string[]
  disabled: boolean
  createdAt: number
  updatedAt: number
}

/** Identitas sesi aktif beserta scope-nya. */
export interface SessionUser {
  username: string
  role: 'owner' | 'sub'
  scopes: string[]
}

interface ParsedHash {
  N: number
  r: number
  p: number
  hex: string
}

function scryptHex(password: string, salt: string, N: number, r: number, p: number): string {
  return scryptSync(password, salt, HASH_KEYLEN, { N, r, p, maxmem: SCRYPT_MAXMEM }).toString('hex')
}

/** Hash baru menyimpan algoritma + parameter; salt acak disimpan terpisah per akun. */
function hashPassword(password: string, salt: string): string {
  const hex = scryptHex(password, salt, SCRYPT_N, SCRYPT_R, SCRYPT_P)
  return `${HASH_TAG}$${SCRYPT_N}$${SCRYPT_R}$${SCRYPT_P}$${hex}`
}

/** Format lama hanya hex (scrypt default N=16384); format baru membawa parameternya. */
function parseHash(hash: string): ParsedHash {
  const [tag, n, r, p, hex] = hash.split('$')
  if (tag === HASH_TAG && hex) {
    const N = Number(n)
    const rr = Number(r)
    const pp = Number(p)
    if (Number.isInteger(N) && N >= 1024 && Number.isInteger(rr) && rr > 0 && Number.isInteger(pp) && pp > 0) {
      return { N, r: rr, p: pp, hex }
    }
  }
  return { N: 16384, r: 8, p: 1, hex: hash }
}

function verifyPassword(password: string, salt: string, hash: string): { ok: boolean; needsRehash: boolean } {
  const parsed = parseHash(hash)
  const candidate = Buffer.from(scryptHex(password, salt, parsed.N, parsed.r, parsed.p), 'hex')
  const expected = Buffer.from(parsed.hex, 'hex')
  const ok = candidate.length > 0 && candidate.length === expected.length && timingSafeEqual(candidate, expected)
  const needsRehash =
    ok &&
    (!hash.startsWith(`${HASH_TAG}$`) || parsed.N !== SCRYPT_N || parsed.r !== SCRYPT_R || parsed.p !== SCRYPT_P)
  return { ok, needsRehash }
}

const DUMMY_SALT = 'yh-md-panel-timing-salt'
let dummyHash: string | null = null

/** Username tak dikenal tetap menjalankan scrypt agar waktu respons tidak membocorkan akun mana yang ada. */
function burnPasswordCheck(password: string): void {
  dummyHash ??= hashPassword('dummy-password', DUMMY_SALT)
  verifyPassword(password, DUMMY_SALT, dummyHash)
}

/** Kredensial owner; dibuat otomatis saat pertama kali (env YHMD_INITIAL_PASS / 123456). */
export function getAuth(): OwnerRow {
  const db = panelDb()
  try {
    const row = db.prepare('SELECT username, salt, hash FROM owner WHERE id = 1').get() as unknown as
      | OwnerRow
      | undefined
    if (row) return row
    const initial = process.env.YHMD_INITIAL_PASS || '123456'
    const salt = randomBytes(SALT_BYTES).toString('hex')
    const data: OwnerRow = {
      username: process.env.YHMD_USERNAME || 'yh-md',
      salt,
      hash: hashPassword(initial, salt)
    }
    db.prepare('INSERT INTO owner(id, username, salt, hash, updated_at) VALUES(1, ?, ?, ?, ?)').run(
      data.username,
      data.salt,
      data.hash,
      Date.now()
    )
    return data
  } finally {
    db.close()
  }
}

const parseScopes = (raw: string): string[] => {
  try {
    const parsed = JSON.parse(raw) as unknown
    return Array.isArray(parsed) ? parsed.filter((s): s is string => typeof s === 'string') : []
  } catch {
    return []
  }
}

const toPublic = (u: SubUserRow): SubUser => ({
  username: u.username,
  scopes: parseScopes(u.scopes),
  disabled: Boolean(u.disabled),
  createdAt: u.created_at,
  updatedAt: u.updated_at
})

function findSubUser(username: string): SubUserRow | undefined {
  const db = panelDb()
  try {
    return db.prepare('SELECT * FROM subusers WHERE username = ?').get(username) as unknown as SubUserRow | undefined
  } finally {
    db.close()
  }
}

/** Nama owner tidak boleh dipakai sub-user. */
function isOwnerName(username: string): boolean {
  return username.toLowerCase() === getAuth().username.toLowerCase()
}

export function listSubUsers(): SubUser[] {
  const db = panelDb()
  try {
    return (db.prepare('SELECT * FROM subusers').all() as unknown as SubUserRow[])
      .map(toPublic)
      .sort((a, b) => a.username.localeCompare(b.username))
  } finally {
    db.close()
  }
}

export function validateUsername(username: string): string | null {
  if (!/^[a-zA-Z0-9._-]{3,32}$/.test(username)) {
    return 'Username 3-32 karakter, hanya huruf, angka, titik, garis bawah, atau strip.'
  }
  if (isOwnerName(username)) return 'Username sudah dipakai owner.'
  return null
}

export function createSubUser(username: string, password: string, scopes: unknown): SubUser {
  const name = username.trim()
  const invalid = validateUsername(name)
  if (invalid) throw new Error(invalid)
  if (password.length < MIN_PASSWORD_LENGTH) throw new Error(`Password minimal ${MIN_PASSWORD_LENGTH} karakter.`)
  const db = panelDb()
  try {
    if (db.prepare('SELECT 1 FROM subusers WHERE username = ?').get(name)) throw new Error('Username sudah ada.')
    const salt = randomBytes(SALT_BYTES).toString('hex')
    const now = Date.now()
    const row: SubUserRow = {
      username: name,
      salt,
      hash: hashPassword(password, salt),
      scopes: JSON.stringify(cleanScopes(scopes)),
      disabled: 0,
      created_at: now,
      updated_at: now
    }
    db.prepare(
      'INSERT INTO subusers(username, salt, hash, scopes, disabled, created_at, updated_at) VALUES(?, ?, ?, ?, ?, ?, ?)'
    ).run(row.username, row.salt, row.hash, row.scopes, row.disabled, row.created_at, row.updated_at)
    return toPublic(row)
  } finally {
    db.close()
  }
}

export function updateSubUser(
  username: string,
  patch: { password?: string; scopes?: unknown; disabled?: boolean }
): SubUser {
  const db = panelDb()
  try {
    const user = db.prepare('SELECT * FROM subusers WHERE username = ?').get(username) as unknown as
      | SubUserRow
      | undefined
    if (!user) throw new Error('Sub-user tidak ditemukan.')
    if (patch.password !== undefined) {
      if (patch.password.length < MIN_PASSWORD_LENGTH)
        throw new Error(`Password minimal ${MIN_PASSWORD_LENGTH} karakter.`)
      user.salt = randomBytes(SALT_BYTES).toString('hex')
      user.hash = hashPassword(patch.password, user.salt)
    }
    if (patch.scopes !== undefined) user.scopes = JSON.stringify(cleanScopes(patch.scopes))
    if (patch.disabled !== undefined) user.disabled = patch.disabled ? 1 : 0
    user.updated_at = Date.now()
    db.prepare('UPDATE subusers SET salt = ?, hash = ?, scopes = ?, disabled = ?, updated_at = ? WHERE username = ?').run(
      user.salt,
      user.hash,
      user.scopes,
      user.disabled,
      user.updated_at,
      username
    )
    return toPublic(user)
  } finally {
    db.close()
  }
}

export function deleteSubUser(username: string): boolean {
  const db = panelDb()
  try {
    const info = db.prepare('DELETE FROM subusers WHERE username = ?').run(username)
    return Number(info.changes) > 0
  } finally {
    db.close()
  }
}

/** Naikkan hash lama ke parameter scrypt terbaru setelah login berhasil. */
function upgradeOwnerHash(password: string): void {
  const salt = randomBytes(SALT_BYTES).toString('hex')
  const db = panelDb()
  try {
    db.prepare('UPDATE owner SET salt = ?, hash = ?, updated_at = ? WHERE id = 1').run(
      salt,
      hashPassword(password, salt),
      Date.now()
    )
  } finally {
    db.close()
  }
}

function upgradeSubUserHash(username: string, password: string): void {
  const salt = randomBytes(SALT_BYTES).toString('hex')
  const db = panelDb()
  try {
    db.prepare('UPDATE subusers SET salt = ?, hash = ?, updated_at = ? WHERE username = ?').run(
      salt,
      hashPassword(password, salt),
      Date.now(),
      username
    )
  } finally {
    db.close()
  }
}

/** Login owner atau sub-user (sub-user nonaktif ditolak). Hash lama otomatis di-upgrade. */
export function checkLogin(username: string, password: string): boolean {
  const auth = getAuth()
  if (username === auth.username) {
    const res = verifyPassword(password, auth.salt, auth.hash)
    if (res.ok && res.needsRehash) upgradeOwnerHash(password)
    return res.ok
  }
  const sub = findSubUser(username)
  if (!sub) {
    burnPasswordCheck(password)
    return false
  }
  const res = verifyPassword(password, sub.salt, sub.hash)
  if (!res.ok || sub.disabled) return false
  if (res.needsRehash) upgradeSubUserHash(sub.username, password)
  return true
}

interface LoginAttempt {
  failures: number
  blockedUntil: number
  last: number
}

const MAX_LOGIN_FAILURES = 5
const BASE_BLOCK_MS = 30_000
const MAX_BLOCK_MS = 15 * 60_000
const loginAttempts = new Map<string, LoginAttempt>()

function pruneLoginAttempts(now: number): void {
  if (loginAttempts.size < 200) return
  for (const [key, attempt] of loginAttempts) {
    if (now - attempt.last > 60 * 60_000) loginAttempts.delete(key)
  }
}

/** Sisa detik blokir untuk kunci ini (0 = boleh mencoba). */
export function loginBlockSeconds(key: string): number {
  const attempt = loginAttempts.get(key)
  if (!attempt || attempt.blockedUntil <= Date.now()) return 0
  return Math.ceil((attempt.blockedUntil - Date.now()) / 1000)
}

/** 5 percobaan gagal = blokir 30 detik, berlipat ganda sampai 15 menit. */
export function recordLoginFailure(key: string): void {
  const now = Date.now()
  pruneLoginAttempts(now)
  const attempt = loginAttempts.get(key) ?? { failures: 0, blockedUntil: 0, last: now }
  attempt.failures += 1
  attempt.last = now
  if (attempt.failures % MAX_LOGIN_FAILURES === 0) {
    const rounds = attempt.failures / MAX_LOGIN_FAILURES
    attempt.blockedUntil = now + Math.min(BASE_BLOCK_MS * 2 ** (rounds - 1), MAX_BLOCK_MS)
  }
  loginAttempts.set(key, attempt)
}

export function clearLoginFailures(key: string): void {
  loginAttempts.delete(key)
}

/** Ganti password milik user yang sedang login. */
export function changeOwnPassword(username: string, current: string, next: string): boolean {
  if (next.length < MIN_PASSWORD_LENGTH) return false
  const auth = getAuth()
  if (username === auth.username) {
    if (!verifyPassword(current, auth.salt, auth.hash).ok) return false
    const salt = randomBytes(SALT_BYTES).toString('hex')
    const db = panelDb()
    try {
      db.prepare('UPDATE owner SET salt = ?, hash = ?, updated_at = ? WHERE id = 1').run(
        salt,
        hashPassword(next, salt),
        Date.now()
      )
    } finally {
      db.close()
    }
    return true
  }
  const db = panelDb()
  try {
    const sub = db.prepare('SELECT * FROM subusers WHERE username = ?').get(username) as unknown as
      | SubUserRow
      | undefined
    if (!sub || !verifyPassword(current, sub.salt, sub.hash).ok) return false
    const salt = randomBytes(SALT_BYTES).toString('hex')
    db.prepare('UPDATE subusers SET salt = ?, hash = ?, updated_at = ? WHERE username = ?').run(
      salt,
      hashPassword(next, salt),
      Date.now(),
      username
    )
    return true
  } finally {
    db.close()
  }
}

function sign(payload: string): string {
  return createHmac('sha256', sessionSecret()).update(payload).digest('base64url')
}

export function createSessionToken(username: string): string {
  const payload = Buffer.from(JSON.stringify({ u: username, exp: Date.now() + SESSION_MAX_AGE * 1000 })).toString(
    'base64url'
  )
  return `${payload}.${sign(payload)}`
}

export function verifySessionToken(token?: string | null): string | null {
  if (!token) return null
  const [payload, sig] = token.split('.')
  if (!payload || !sig) return null
  const expected = sign(payload)
  if (sig.length !== expected.length || !timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return null
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as { u?: string; exp?: number }
    if (!data.u || !data.exp || data.exp < Date.now()) return null
    return data.u
  } catch {
    return null
  }
}

/** Username sesi aktif, null kalau belum login. */
export async function getSession(): Promise<string | null> {
  const jar = await cookies()
  return verifySessionToken(jar.get(SESSION_COOKIE)?.value)
}

/** Sesi aktif lengkap dengan role & scope; null kalau user sudah dihapus/dinonaktifkan. */
export async function getSessionUser(): Promise<SessionUser | null> {
  const username = await getSession()
  if (!username) return null
  const auth = getAuth()
  if (username === auth.username) return { username, role: 'owner', scopes: [...SCOPE_KEYS] }
  const sub = findSubUser(username)
  if (!sub || sub.disabled) return null
  return { username, role: 'sub', scopes: parseScopes(sub.scopes) }
}
