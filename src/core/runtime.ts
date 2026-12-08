import type { WASocket } from 'baileys'
import type { Logger } from 'pino'
import type { YhmdConfig } from './define-config.js'
import type { AppDatabase } from './database.js'
import type { AuthStore } from './auth-store.js'
import type { PluginRegistry } from './registry.js'
import type { GroupCache } from './groups.js'
import type { BotMode } from './define-config.js'

/** State bersama seluruh bagian bot. */
export class Runtime {
  sock: WASocket | null = null
  startedAt = Date.now()
  connectedAt: number | null = null
  waVersion: number[] | null = null

  constructor(
    readonly config: YhmdConfig,
    readonly logger: Logger,
    /** logger khusus Baileys (level terpisah) */
    readonly baileysLogger: Logger,
    readonly db: AppDatabase,
    readonly auth: AuthStore,
    readonly registry: PluginRegistry,
    readonly groups: GroupCache
  ) {}

  get mode(): BotMode {
    const saved = this.db.getSetting('mode')
    return saved === 'self' || saved === 'public' ? saved : this.config.mode
  }

  set mode(value: BotMode) {
    this.db.setSetting('mode', value)
  }

  get uptime(): number {
    return Date.now() - this.startedAt
  }
}
