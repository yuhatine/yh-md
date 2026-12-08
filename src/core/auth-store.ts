import Sqlite from 'better-sqlite3'
import { BufferJSON, initAuthCreds, proto } from 'baileys'
import type { AuthenticationCreds, AuthenticationState, SignalDataSet, SignalDataTypeMap } from 'baileys'

/**
 * Auth state Baileys yang disimpan di SQLite
 * (pengganti useMultiFileAuthState yang tidak disarankan untuk produksi).
 */
export function createAuthStore(file: string) {
  const db = new Sqlite(file)
  db.pragma('journal_mode = WAL')
  db.exec('CREATE TABLE IF NOT EXISTS auth (key TEXT PRIMARY KEY, value TEXT NOT NULL)')

  const getStmt = db.prepare('SELECT value FROM auth WHERE key = ?')
  const putStmt = db.prepare(
    'INSERT INTO auth(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'
  )
  const delStmt = db.prepare('DELETE FROM auth WHERE key = ?')

  const read = (key: string): unknown => {
    const row = getStmt.get(key) as { value: string } | undefined
    return row ? JSON.parse(row.value, BufferJSON.reviver) : null
  }
  const write = (key: string, data: unknown) => putStmt.run(key, JSON.stringify(data, BufferJSON.replacer))

  const applyKeys = db.transaction((data: SignalDataSet) => {
    for (const category of Object.keys(data) as (keyof SignalDataTypeMap)[]) {
      const items = data[category] ?? {}
      for (const id of Object.keys(items)) {
        const value = items[id]
        const key = `${category}:${id}`
        if (value) write(key, value)
        else delStmt.run(key)
      }
    }
  })

  return {
    /** Baca state terbaru dari DB (kredensial baru jika belum ada). */
    load(): { state: AuthenticationState; saveCreds: () => void } {
      const creds = (read('creds') as AuthenticationCreds | null) ?? initAuthCreds()
      const state: AuthenticationState = {
        creds,
        keys: {
          get: async (type, ids) => {
            const out: { [id: string]: SignalDataTypeMap[typeof type] } = {}
            for (const id of ids) {
              let value = read(`${type}:${id}`) as SignalDataTypeMap[typeof type] | null
              if (type === 'app-state-sync-key' && value) {
                value = proto.Message.AppStateSyncKeyData.fromObject(value as object) as unknown as SignalDataTypeMap[typeof type]
              }
              if (value) out[id] = value
            }
            return out
          },
          set: async (data) => {
            applyKeys(data)
          }
        }
      }
      return { state, saveCreds: () => void write('creds', state.creds) }
    },
    /** Hapus seluruh sesi (dipanggil saat logout). */
    clear(): void {
      db.exec('DELETE FROM auth')
    },
    close(): void {
      db.close()
    }
  }
}

export type AuthStore = ReturnType<typeof createAuthStore>
