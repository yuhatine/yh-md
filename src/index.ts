import { existsSync, mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { startAdminJobs } from './core/admin-jobs.js'
import { AppDatabase } from './core/database.js'
import { createAuthStore } from './core/auth-store.js'
import { config } from './core/config.js'
import { connect } from './core/connection.js'
import { GroupCache } from './core/groups.js'
import { createLogger } from './core/logger.js'
import { startOutbox } from './core/outbox.js'
import { PluginRegistry } from './core/registry.js'
import { Runtime } from './core/runtime.js'
import { readPackageInfo } from './core/utils.js'

// muat kredensial (.env) jika ada
if (existsSync('.env')) process.loadEnvFile('.env')

async function main() {
  const logger = createLogger(config)
  const baileysLogger = logger.child({ module: 'baileys' }, { level: config.baileysLogLevel })
  const pkg = readPackageInfo()

  for (const file of [config.paths.database, config.paths.auth]) mkdirSync(dirname(file), { recursive: true })

  const db = new AppDatabase(config.paths.database)
  const auth = createAuthStore(config.paths.auth)
  const registry = new PluginRegistry(new URL('./plugins/', import.meta.url), logger)
  const rt = new Runtime(config, logger, baileysLogger, db, auth, registry, new GroupCache())

  logger.info(`🚀 ${config.bot.name} v${pkg.version} • Baileys ${pkg.baileys} • Node ${process.version}`)

  const res = await registry.load()
  logger.info(`🧩 ${res.commands} command dimuat dari ${res.plugins} plugin`)
  if (config.hotReload) registry.watch(() => rt.sock && registry.setupAll(rt.sock, rt))

  const shutdown = (signal: string) => {
    logger.info(`${signal} diterima, menutup bot...`)
    registry.stop()
    try {
      rt.sock?.end(undefined)
      db.close()
      auth.close()
    } finally {
      process.exit(0)
    }
  }
  process.on('SIGINT', () => shutdown('SIGINT'))
  process.on('SIGTERM', () => shutdown('SIGTERM'))
  process.on('unhandledRejection', (err) => logger.error({ err }, 'unhandledRejection'))
  process.on('uncaughtException', (err) => logger.error({ err }, 'uncaughtException'))

  startOutbox(rt)
  startAdminJobs(rt)
  await connect(rt)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
