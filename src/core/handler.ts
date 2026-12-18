import type { WAMessage } from 'baileys'
import { isJidBroadcast, jidNormalizedUser } from 'baileys'
import type { Ctx } from './plugin.js'
import { isBanned } from './bans.js'
import { isGroupAdmin } from './groups.js'
import { consumeLimit } from './limits.js'
import type { Runtime } from './runtime.js'
import { serialize } from './serialize.js'

const cooldowns = new Map<string, number>()

function parseCommand(text: string, prefixes: string[]) {
  const t = text.trimStart()
  const prefix = prefixes.find((p) => t.startsWith(p))
  if (!prefix) return null
  const body = t.slice(prefix.length).trim()
  if (!body) return null
  const first = body.split(/\s+/)[0]!
  const rest = body.slice(first.length).trim()
  return { prefix, command: first.toLowerCase(), text: rest, args: rest ? rest.split(/\s+/) : [] }
}

export async function handleMessage(rt: Runtime, raw: WAMessage): Promise<void> {
  const sock = rt.sock
  if (!sock) return
  const { config } = rt

  const chat = raw.key.remoteJid
  if (!chat) return

  // catat semua chat yang dilihat bot (termasuk channel) untuk daftar target di panel
  rt.db.touchChat(chat, raw.pushName ?? null)

  if (isJidBroadcast(chat) || chat.endsWith('@newsletter')) return

  const m = await serialize(sock, raw)
  if (!m || m.type === 'protocolMessage' || m.type === 'reactionMessage') return

  if (config.autoRead) void sock.readMessages([m.key]).catch(() => undefined)

  const parsed = parseCommand(m.text, config.prefixes)
  if (!parsed) return
  const entry = rt.registry.find(parsed.command)
  if (!entry) return
  const { command: cmd } = entry

  const isOwner = m.fromMe || config.owners.some((o) => o.number === m.senderNumber)

  // master switch .off: abaikan semua command termasuk dari owner & admin.
  // Pengecualian: owner tetap bisa memakai .on/.off untuk menyalakan lagi.
  if (!rt.enabled && (!isOwner || (cmd.name !== 'on' && cmd.name !== 'off'))) return

  // mode self: hanya owner yang dilayani
  if (rt.mode === 'self' && !isOwner) return

  const msg = config.messages

  // user yang dibanned tidak bisa memakai command apa pun (owner tetap bebas)
  if (!isOwner && isBanned(rt.db, [m.sender, ...m.senderIds])) {
    return void (await m.reply(msg.banned))
  }

  if (cmd.owner && !isOwner) return void (await m.reply(msg.ownerOnly))
  if (cmd.group && !m.isGroup) return void (await m.reply(msg.groupOnly))
  if (cmd.private && m.isGroup) return void (await m.reply(msg.privateOnly))

  let group: Ctx['group']
  if (m.isGroup && (cmd.admin || cmd.botAdmin)) {
    group = await rt.groups.get(sock, m.chat)
  }
  if (cmd.admin && !isOwner && !(group && isGroupAdmin(group, m.senderIds))) {
    return void (await m.reply(msg.adminOnly))
  }
  if (cmd.botAdmin && m.isGroup) {
    const botIds = [sock.user?.id, sock.user?.lid].filter(Boolean).map((x) => jidNormalizedUser(x!))
    if (!isGroupAdmin(group!, botIds)) return void (await m.reply(msg.botAdminOnly))
  }

  // cooldown (owner dibebaskan)
  if (!isOwner) {
    const wait = cmd.cooldown ?? config.cooldownMs
    const id = `${m.sender}:${cmd.name}`
    const until = cooldowns.get(id) ?? 0
    if (until > Date.now()) {
      const s = Math.ceil((until - Date.now()) / 1000)
      return void (await m.reply(msg.cooldown.replace('{s}', String(s))))
    }
    cooldowns.set(id, Date.now() + wait)
  }

  // kuota command per user (owner bebas)
  if (!isOwner) {
    const quota = consumeLimit(rt.db, [m.sender, ...m.senderIds])
    if (!quota.allowed) {
      const wait = Math.max(1, Math.ceil((quota.resetAt - Date.now()) / 1000))
      return void (await m.reply(
        msg.limit.replace('{limit}', String(quota.limit)).replace('{s}', String(wait))
      ))
    }
  }

  rt.db.touchUser(m.sender, m.pushName)
  rt.logger.info(`CMD ${parsed.prefix}${parsed.command} ← ${m.senderNumber || m.sender} @ ${m.isGroup ? 'group' : 'private'}`)

  const startedAt = Date.now()
  let ok = true
  try {
    await cmd.run({
      sock,
      rt,
      m,
      command: parsed.command,
      prefix: parsed.prefix,
      args: parsed.args,
      text: parsed.text,
      isOwner,
      group
    })
    rt.db.recordCommand(m.sender, cmd.name)
  } catch (err) {
    ok = false
    rt.logger.error({ err }, `Command ${cmd.name} gagal`)
    await m.reply(msg.error).catch(() => undefined)
  } finally {
    rt.db.logCommand({
      ts: startedAt,
      command: parsed.command,
      plugin: entry.plugin,
      user: m.sender,
      chat: m.chat,
      isGroup: m.isGroup,
      ok,
      ms: Date.now() - startedAt
    })
  }
}
