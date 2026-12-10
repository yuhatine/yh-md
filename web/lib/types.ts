/** Tipe data bersama antara server (API) dan client (UI). */

export interface ProcInfo {
  pid: number
  ppid: number
  etime: string
  args: string
}

export interface BotStatus {
  running: boolean
  session: string
  panePid: number | null
  processes: ProcInfo[]
  projectRoot: string
}

export interface GitInfo {
  branch: string
  changes: string[]
  log: string[]
}

export interface StatusResponse extends BotStatus {
  git: GitInfo
}

export interface Entry {
  name: string
  path: string
  type: 'file' | 'dir' | 'other'
  size: number
  mtime: number
}

export interface DirListing {
  path: string
  entries: Entry[]
}

export interface FileContent {
  path: string
  size: number
  mtime: number
  binary: boolean
  content: string
}

/** Satu baris command_log dari database bot. */
export interface LogEntry {
  id: number
  ts: number
  command: string
  plugin: string
  user: string
  chat: string
  isGroup: boolean
  ok: boolean
  ms: number
}

export interface LogsData {
  dbPath: string
  /** false = tabel command_log belum ada (bot belum di-restart setelah update) */
  hasLog: boolean
  entries: LogEntry[]
  totalLogged: number
  today: number
  topCommands: { command: string; count: number }[]
  topPlugins: { plugin: string; count: number }[]
  allTime: {
    commands: number
    users: number
    top: { command: string; count: number }[]
  }
}

/** Satu pesan keluar dari tabel outbox. */
export interface OutboxEntry {
  id: number
  ts: number
  target: string
  text: string
  status: 'pending' | 'sent' | 'failed'
  sentAt: number | null
  error: string | null
}

/** Job admin yang diantrekan panel dan dieksekusi bot. */
export interface AdminJob {
  id: number
  ts: number
  action: string
  params: { group?: string; user?: string }
  status: 'pending' | 'done' | 'failed'
  result: string | null
  error: string | null
  doneAt: number | null
}

export interface GroupSummary {
  id: string
  subject: string
  size: number
}

export interface GroupParticipant {
  id: string
  admin: string | null
}

export interface GroupInfo {
  id: string
  subject: string
  participants: GroupParticipant[]
}

/** Data lengkap halaman Sub-user. */
export interface SubUserInfo {
  username: string
  scopes: string[]
  disabled: boolean
  createdAt: number
  updatedAt: number
}

export interface UsersData {
  owner: string
  me: { username: string; role: 'owner' | 'sub'; scopes: string[] }
  scopes: { key: string; label: string; desc: string }[]
  users: SubUserInfo[]
}

/** Satu baris tabel settings bot di Advanced Settings. */
export interface AdvancedSettingRow {
  key: string
  value: string | null
  category: 'runtime' | 'ban' | 'welcome' | 'goodbye' | 'limit' | 'other'
}

/** Data halaman Advanced Settings. */
export interface AdvancedData {
  dbPath: string
  config: string
  settings: AdvancedSettingRow[]
}

/** Info database SQLite panel (Settings → Database). */
export interface PanelDbInfo {
  path: string
  size: number
  mtime: number
  owner: string | null
  subusers: number
}

/** Data lengkap halaman Admin Control. */
export interface AdminData {
  dbPath: string
  running: boolean
  mode: 'public' | 'self'
  defaultLimit: number
  banned: string[]
  jobs: AdminJob[]
  pending: number
  /** hasil job list_groups terakhir */
  groups: GroupSummary[] | null
  /** hasil job group_info terakhir */
  groupInfo: GroupInfo | null
}
