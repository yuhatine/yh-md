import { createHmac, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { cookies } from 'next/headers'
import { DATA_DIR } from './paths'

const AUTH_FILE = join(DATA_DIR, 'auth.json')
const SECRET_FILE = join(DATA_DIR, 'secret')
export const SESSION_COOKIE = 'yhmd_session'
export const SESSION_MAX_AGE = 60 * 60 * 24 * 7 // 7 hari

interface AuthFile {
  username: string
  salt: string
  hash: string
}

function ensureDir() {
  mkdirSync(DATA_DIR, { recursive: true })
}

function secret(): string {
  ensureDir()
  if (!existsSync(SECRET_FILE)) {
    writeFileSync(SECRET_FILE, randomBytes(32).toString('hex'), { mode: 0o600 })
  }
  return readFileSync(SECRET_FILE, 'utf8').trim()
}

function hashPassword(password: string, salt: string): string {
  return scryptSync(password, salt, 64).toString('hex')
}

/** Kredensial tersimpan; dibuat otomatis saat pertama kali (env YHMD_INITIAL_PASS / 123456). */
export function getAuth(): AuthFile {
  ensureDir()
  if (!existsSync(AUTH_FILE)) {
    const initial = process.env.YHMD_INITIAL_PASS || '123456'
    const salt = randomBytes(16).toString('hex')
    const data: AuthFile = {
      username: process.env.YHMD_USERNAME || 'yh-md',
      salt,
      hash: hashPassword(initial, salt)
    }
    writeFileSync(AUTH_FILE, JSON.stringify(data, null, 2), { mode: 0o600 })
    return data
  }
  return JSON.parse(readFileSync(AUTH_FILE, 'utf8')) as AuthFile
}

function verifyPassword(password: string, auth: AuthFile): boolean {
  const hash = hashPassword(password, auth.salt)
  return timingSafeEqual(Buffer.from(hash), Buffer.from(auth.hash))
}

export function checkLogin(username: string, password: string): boolean {
  const auth = getAuth()
  if (username !== auth.username) return false
  return verifyPassword(password, auth)
}

/** Ganti password; false kalau password lama salah. */
export function changePassword(current: string, next: string): boolean {
  const auth = getAuth()
  if (!verifyPassword(current, auth)) return false
  const salt = randomBytes(16).toString('hex')
  const data: AuthFile = { username: auth.username, salt, hash: hashPassword(next, salt) }
  writeFileSync(AUTH_FILE, JSON.stringify(data, null, 2), { mode: 0o600 })
  return true
}

function sign(payload: string): string {
  return createHmac('sha256', secret()).update(payload).digest('base64url')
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
