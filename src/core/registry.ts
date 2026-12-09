import { readdirSync, watch, type FSWatcher } from 'node:fs'
import { basename, extname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import type { Logger } from 'pino'
import type { WASocket } from 'baileys'
import type { Command, Plugin } from './plugin.js'
import type { Runtime } from './runtime.js'
import { capitalize } from './utils.js'

export interface RegisteredCommand {
  command: Command
  /** nama plugin dari file, mis. "rvo" */
  plugin: string
  /** kategori dari file, mis. "Tools" */
  category: string
  file: string
}

/**
 * Pemuat plugin berbasis file.
 *   <nama>.ts           → kategori = nama      (basic.ts      → Basic)
 *   <nama>.<kategori>.ts → kategori = kategori  (rvo.tools.ts  → Tools)
 *   _<nama>.ts           → plugin stealth: tetap dimuat dan setup() jalan,
 *                          tetapi command tidak didaftarkan & tidak di menu
 */
export class PluginRegistry {
  private byName = new Map<string, RegisteredCommand>()
  private list: RegisteredCommand[] = []
  private plugins: { file: string; plugin: Plugin }[] = []
  private watcher: FSWatcher | null = null
  private timer: NodeJS.Timeout | null = null
  private readonly dir: string

  constructor(dirUrl: URL, private readonly logger: Logger) {
    this.dir = fileURLToPath(dirUrl)
  }

  static parseFilename(file: string): { plugin: string; category: string } {
    const base = basename(file, extname(file))
    const [plugin = base, category = plugin] = base.split('.')
    return { plugin, category: capitalize(category) }
  }

  async load(): Promise<{ plugins: number; commands: number; errors: string[] }> {
    const files = readdirSync(this.dir).filter(
      (f) => /\.(ts|js)$/.test(f) && !f.endsWith('.d.ts')
    )
    const byName = new Map<string, RegisteredCommand>()
    const list: RegisteredCommand[] = []
    const errors: string[] = []
    const loaded: { file: string; plugin: Plugin }[] = []
    let plugins = 0

    for (const file of files) {
      const stealth = basename(file).startsWith('_')
      try {
        // query string = cache-buster supaya hot reload mengambil versi terbaru
        const mod = (await import(`${pathToFileURL(join(this.dir, file)).href}?t=${Date.now()}`)) as {
          default?: Plugin
        }
        const plugin = mod.default
        if (!plugin || !Array.isArray(plugin.commands)) {
          throw new Error('default export harus berupa definePlugin({ commands: [...] })')
        }
        const { plugin: name, category } = PluginRegistry.parseFilename(file)
        plugins++
        loaded.push({ file, plugin })
        if (stealth) {
          if (plugin.commands.length) {
            this.logger.warn(`Plugin stealth ${file} punya command; command diabaikan`)
          }
          continue
        }
        for (const command of plugin.commands) {
          const entry: RegisteredCommand = { command, plugin: name, category, file }
          list.push(entry)
          for (const key of [command.name, ...(command.aliases ?? [])].map((k) => k.toLowerCase())) {
            const clash = byName.get(key)
            if (clash) this.logger.warn(`Command "${key}" di ${file} menimpa ${clash.file}`)
            byName.set(key, entry)
          }
        }
      } catch (err) {
        errors.push(`${file}: ${(err as Error).message}`)
        this.logger.error({ err }, `Gagal memuat plugin ${file}`)
      }
    }

    this.byName = byName
    this.list = list
    this.plugins = loaded
    return { plugins, commands: list.length, errors }
  }

  /** Jalankan plugin.setup(sock, rt) untuk semua plugin. */
  setupAll(sock: WASocket, rt: Runtime): void {
    for (const { file, plugin } of this.plugins) {
      try {
        plugin.setup?.(sock, rt)
      } catch (err) {
        this.logger.error({ err }, `setup plugin ${file} gagal`)
      }
    }
  }

  find(name: string): RegisteredCommand | undefined {
    return this.byName.get(name.toLowerCase())
  }

  all(): RegisteredCommand[] {
    return this.list
  }

  /** Command dikelompokkan per kategori (urut abjad). */
  categories(includeHidden = false): Map<string, RegisteredCommand[]> {
    const map = new Map<string, RegisteredCommand[]>()
    for (const entry of this.list) {
      if (entry.command.hidden && !includeHidden) continue
      const arr = map.get(entry.category) ?? []
      arr.push(entry)
      map.set(entry.category, arr)
    }
    return new Map([...map.entries()].sort(([a], [b]) => a.localeCompare(b)))
  }

  watch(onReload?: () => void): void {
    if (this.watcher) return
    this.watcher = watch(this.dir, () => {
      if (this.timer) clearTimeout(this.timer)
      this.timer = setTimeout(async () => {
        const res = await this.load()
        this.logger.info(`🔄 Plugin di-reload: ${res.commands} command dari ${res.plugins} plugin`)
        onReload?.()
      }, 300)
    })
  }

  stop(): void {
    this.watcher?.close()
    this.watcher = null
  }
}
