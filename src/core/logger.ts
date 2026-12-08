import pino, { type Logger } from 'pino'
import type { YhmdConfig } from './define-config.js'

export function createLogger(config: YhmdConfig): Logger {
  return pino({
    level: config.logLevel,
    transport: {
      target: 'pino-pretty',
      options: { colorize: true, translateTime: 'SYS:HH:MM:ss', ignore: 'pid,hostname' }
    }
  })
}
