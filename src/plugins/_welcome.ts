/**
 * Name : Welcome & Goodbye Grup (stealth)
 * Stealth : diawali "_" → tanpa command, tidak muncul di menu.
 * Konfigurasi opsional per grup lewat tabel settings:
 *   welcome:<jid> / goodbye:<jid> → {"on":true,"text":"..."}
 * Placeholder : {user} {nama} {grup}
 */

import { jidNormalizedUser, type WASocket } from 'baileys'
import type { AppDatabase } from '../core/database.js'
import { definePlugin } from '../core/plugin.js'
import type { Runtime } from '../core/runtime.js'

export type EventKind = 'welcome' | 'goodbye'

export interface EventConfig {
  on: boolean
  text: string
}

export const DEFAULT_TEXT: Record<EventKind, string> = {
  welcome: '👋 Selamat datang {user} di *{grup}*!\nSemoga betah ya~',
  goodbye: '👋 {nama} telah keluar dari *{grup}*.\nSampai jumpa!'
}

const ATTACHED_KEY = Symbol.for('yh-md.welcome.attached')

const settingKey = (kind: EventKind, group: string): string => `${kind}:${group}`

/** Ambil pengaturan welcome/goodbye satu grup (default aktif dengan template bawaan). */
export function getEventConfig(db: AppDatabase, kind: EventKind, group: string): EventConfig {
  const fallback: EventConfig = { on: true, text: DEFAULT_TEXT[kind] }
  const raw = db.getSetting(settingKey(kind, group))
  if (!raw) return fallback
  try {
    const parsed = JSON.parse(raw) as Partial<EventConfig>
    return {
      on: parsed.on !== false,
      text: typeof parsed.text === 'string' && parsed.text.trim() ? parsed.text : fallback.text
    }
  } catch {
    return fallback
  }
}

export function setEventConfig(db: AppDatabase, kind: EventKind, group: string, cfg: EventConfig): void {
  db.setSetting(settingKey(kind, group), JSON.stringify(cfg))
}

export interface TemplateTarget {
  jid: string
  name: string
}

export interface Rendered {
  text: string
  mentions: string[]
}

/** Isi placeholder template; {user} otomatis jadi mention. */
export function renderTemplate(template: string, target: TemplateTarget, groupName: string): Rendered {
  const wantsMention = template.includes('{user}')
  const text = template
    .replaceAll('{user}', `@${target.jid.split('@')[0]}`)
    .replaceAll('{nama}', target.name)
    .replaceAll('{grup}', groupName)
  return { text, mentions: wantsMention ? [target.jid] : [] }
}

interface ParticipantsUpdate {
  id: string
  action: string
  participants: {
    id: string
    phoneNumber?: string
    name?: string
    notify?: string
    username?: string
  }[]
}

/** Kirim welcome saat anggota masuk dan goodbye saat keluar. */
export async function handleParticipantsUpdate(
  sock: WASocket,
  rt: Runtime,
  ev: ParticipantsUpdate
): Promise<void> {
  const kind: EventKind | null = ev.action === 'add' ? 'welcome' : ev.action === 'remove' ? 'goodbye' : null
  if (!kind) return
  if (!rt.enabled) return
  if (!rt.config[kind]) return

  const cfg = getEventConfig(rt.db, kind, ev.id)
  if (!cfg.on) return

  const meta = await rt.groups.get(sock, ev.id).catch(() => null)
  const groupName = meta?.subject || 'grup ini'
  const selfIds = new Set(
    [sock.user?.id, sock.user?.lid].filter(Boolean).map((x) => jidNormalizedUser(x!))
  )

  for (const p of ev.participants) {
    if (!p.id) continue
    if ([p.id, p.phoneNumber].some((x) => x && selfIds.has(jidNormalizedUser(x)))) continue
    const name = p.name || p.notify || p.username || p.id.split('@')[0]!
    const { text, mentions } = renderTemplate(cfg.text, { jid: p.id, name }, groupName)
    await sock.sendMessage(ev.id, { text, mentions }).catch(() => undefined)
  }
}

export const __test = { getEventConfig, setEventConfig, renderTemplate, handleParticipantsUpdate }

export default definePlugin({
  commands: [],

  setup(sock, rt) {
    const marked = sock as unknown as Record<symbol, boolean>
    if (marked[ATTACHED_KEY]) return
    marked[ATTACHED_KEY] = true
    sock.ev.on('group-participants.update', (ev) => {
      void handleParticipantsUpdate(sock, rt, ev)
    })
  }
})
