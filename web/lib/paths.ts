import { join, resolve } from 'node:path'

/** Root proyek bot (folder induk dari web/). */
export const PROJECT_ROOT = resolve(process.env.YHMD_PROJECT_ROOT ?? join(process.cwd(), '..'))

/** Nama sesi tmux tempat bot berjalan. */
export const TMUX_SESSION = process.env.YHMD_TMUX_SESSION ?? 'yhmd'

/** Folder data panel (database SQLite panel.db). Tidak masuk git. */
export const DATA_DIR = join(process.cwd(), '.data')
