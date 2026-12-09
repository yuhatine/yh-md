/**
 * Kuota pemakaian command per user (window tetap 10 menit).
 * Limit default bisa diubah owner; tiap user bisa punya override sendiri.
 */

import type { AppDatabase } from './database.js'

export const LIMIT_WINDOW_MS = 10 * 60_000
export const DEFAULT_LIMIT = 25

const DEFAULT_KEY = 'limit:default'
const userKey = (jid: string) => `limit:user:${jid}`

interface Usage {
  count: number
  /** epoch ms kapan kuota direset */
  resetAt: number
}

// kuota disimpan di memori (reset saat bot restart)
const usage = new Map<string, Usage>()

export function getDefaultLimit(db: AppDatabase): number {
  const n = Number(db.getSetting(DEFAULT_KEY))
  return Number.isFinite(n) && n >= 1 ? Math.floor(n) : DEFAULT_LIMIT
}

export function setDefaultLimit(db: AppDatabase, limit: number): void {
  db.setSetting(DEFAULT_KEY, String(Math.floor(limit)))
}

/** Override limit user (null = tidak ada, pakai default). Cek semua id (PN/LID). */
export function getUserLimit(db: AppDatabase, ids: string[]): number | null {
  for (const id of ids) {
    if (!id) continue
    const raw = db.getSetting(userKey(id))
    if (raw === null) continue
    const n = Number(raw)
    if (Number.isFinite(n) && n >= 1) return Math.floor(n)
  }
  return null
}

export function setUserLimit(db: AppDatabase, jid: string, limit: number): void {
  db.setSetting(userKey(jid), String(Math.floor(limit)))
}

export function getEffectiveLimit(db: AppDatabase, ids: string[]): number {
  return getUserLimit(db, ids) ?? getDefaultLimit(db)
}

export interface LimitCheck {
  allowed: boolean
  limit: number
  used: number
  remaining: number
  /** epoch ms kapan kuota direset */
  resetAt: number
}

/** Pakai satu jatah command; hanya dihitung jika masih diizinkan. */
export function consumeLimit(db: AppDatabase, ids: string[], now = Date.now()): LimitCheck {
  const limit = getEffectiveLimit(db, ids)
  const key = ids.find(Boolean) ?? 'unknown'

  let entry = usage.get(key)
  if (!entry || now >= entry.resetAt) {
    entry = { count: 0, resetAt: now + LIMIT_WINDOW_MS }
    usage.set(key, entry)
    // buang window yang sudah kedaluwarsa sesekali
    if (usage.size > 500) for (const [k, v] of usage) if (now >= v.resetAt) usage.delete(k)
  }

  const allowed = entry.count < limit
  if (allowed) entry.count++

  return {
    allowed,
    limit,
    used: entry.count,
    remaining: Math.max(0, limit - entry.count),
    resetAt: entry.resetAt
  }
}
