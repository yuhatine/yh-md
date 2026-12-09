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
