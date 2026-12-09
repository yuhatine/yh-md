import type { GroupMetadata, WASocket } from 'baileys'
import type { Msg } from './serialize.js'
import type { Runtime } from './runtime.js'

/** Konteks yang diterima setiap command saat dijalankan. */
export interface Ctx {
  sock: WASocket
  rt: Runtime
  m: Msg
  /** nama command yang diketik user (bisa alias) */
  command: string
  prefix: string
  args: string[]
  /** semua teks setelah command */
  text: string
  isOwner: boolean
  /** metadata grup (terisi jika chat grup & command butuh admin) */
  group?: GroupMetadata
}

export interface Command {
  name: string
  aliases?: string[]
  description: string
  /** contoh pemakaian tanpa prefix, mis. 'help [command]' */
  usage?: string
  /** baris detail tambahan yang ditampilkan di '.help <command>' */
  details?: string[]
  owner?: boolean
  group?: boolean
  private?: boolean
  admin?: boolean
  botAdmin?: boolean
  /** cooldown khusus (ms), menimpa config.cooldownMs */
  cooldown?: number
  /** sembunyikan dari .menu */
  hidden?: boolean
  run: (ctx: Ctx) => Promise<void> | void
}

/**
 * Satu file plugin = satu objek Plugin berisi satu/lebih command.
 * Kategori ditentukan dari NAMA FILE:
 *   basic.ts      → kategori "Basic"
 *   rvo.tools.ts  → kategori "Tools"
 */
export interface Plugin {
  commands: Command[]
  /**
   * Opsional. Dipanggil setiap socket baru dibuat (dan setelah hot reload),
   * untuk memasang listener/hook milik plugin. Harus idempoten per socket.
   */
  setup?: (sock: WASocket, rt: Runtime) => void
}

export const definePlugin = (plugin: Plugin): Plugin => plugin
