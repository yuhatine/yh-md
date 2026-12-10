/** Katalog scope akses sub-user panel. Dipakai server & client. */

export const SCOPES = [
  { key: 'dashboard', label: 'Dashboard', desc: 'Status bot & kontrol proses (start / restart / stop / kill).' },
  { key: 'files', label: 'File Browser', desc: 'Baca, buat, ubah, dan hapus file proyek.' },
  { key: 'terminal', label: 'Terminal', desc: 'Lihat dan kirim input ke terminal bot (tmux).' },
  { key: 'logs', label: 'Log Command', desc: 'Riwayat pemakaian command/plugin.' },
  { key: 'message', label: 'Kirim Pesan', desc: 'Kirim pesan apa pun sebagai bot.' },
  { key: 'admin', label: 'Admin Control', desc: 'Kelola grup, anggota, mode, limit, dan ban.' },
  { key: 'users', label: 'Sub-user', desc: 'Kelola akun sub-user dan scope-nya.' },
  { key: 'settings', label: 'Pengaturan', desc: 'Lihat ENV dan ganti password sendiri.' }
] as const

export type Scope = (typeof SCOPES)[number]['key']

export const SCOPE_KEYS: Scope[] = SCOPES.map((s) => s.key)

/** Path halaman pertama → scope yang dibutuhkan. */
export const PAGE_SCOPE: Record<string, Scope> = {
  '': 'dashboard',
  files: 'files',
  terminal: 'terminal',
  logs: 'logs',
  message: 'message',
  admin: 'admin',
  users: 'users',
  settings: 'settings'
}

/** Kebalikan PAGE_SCOPE: scope → halaman utamanya. */
export const SCOPE_PATH: Record<Scope, string> = {
  dashboard: '/',
  files: '/files',
  terminal: '/terminal',
  logs: '/logs',
  message: '/message',
  admin: '/admin',
  users: '/users',
  settings: '/settings'
}

/** Halaman pertama yang boleh dibuka user (untuk redirect setelah login). */
export function homeFor(role: 'owner' | 'sub' | undefined, scopes: string[]): string {
  if (role === 'owner') return '/'
  for (const key of SCOPE_KEYS) {
    if (scopes.includes(key)) return SCOPE_PATH[key]
  }
  return '/'
}

/** Scope untuk pathname tertentu (null = halaman bebas). */
export function scopeForPath(pathname: string): Scope | null {
  const segment = pathname.split('/').filter(Boolean)[0] ?? ''
  return PAGE_SCOPE[segment] ?? null
}

/** Owner selalu boleh; sub-user harus punya scope-nya. */
export function canAccess(role: 'owner' | 'sub' | undefined, scopes: string[], scope: Scope | null): boolean {
  if (!scope) return true
  if (role === 'owner') return true
  return scopes.includes(scope)
}

/** Sanitasi daftar scope dari input user (hanya yang dikenal, unik). */
export function cleanScopes(input: unknown): Scope[] {
  if (!Array.isArray(input)) return []
  const set = new Set(input.filter((s): s is string => typeof s === 'string'))
  return SCOPE_KEYS.filter((k) => set.has(k))
}
