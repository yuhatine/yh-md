import raw from '../../yhmd.config.js'
import { resolveConfig } from './define-config.js'

export const config = resolveConfig(raw)
export type { YhmdConfig } from './define-config.js'
