/**
 * Daftar user yang dibanned: tidak bisa memakai command apa pun.
 * Disimpan di tabel settings SQLite (per id PN/LID), jadi tetap ada setelah restart.
 */

import type { AppDatabase } from './database.js'

const banKey = (jid: string) => `ban:user:${jid}`

/** true jika salah satu id (PN/LID) user sedang dibanned. */
export function isBanned(db: AppDatabase, ids: string[]): boolean {
  return ids.some((id) => Boolean(id) && db.getSetting(banKey(id)) !== null)
}

export function banUser(db: AppDatabase, jid: string): void {
  if (jid) db.setSetting(banKey(jid), '1')
}

/** true jika memang ada ban yang dihapus. */
export function unbanUser(db: AppDatabase, jid: string): boolean {
  if (!jid || db.getSetting(banKey(jid)) === null) return false
  db.deleteSetting(banKey(jid))
  return true
}
