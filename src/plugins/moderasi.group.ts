/**
 * Name : Moderasi Grup
 * Usage : .kick (reply/mention) | .add <nomor_atau_jid>
 *         .ban (reply/mention) | .unban (reply/mention)
 */

import { jidNormalizedUser, type GroupMetadata, type WASocket } from 'baileys'
import { banUser, isBanned, unbanUser } from '../core/bans.js'
import { normalizeNumber } from '../core/define-config.js'
import { definePlugin, type Command, type Ctx } from '../core/plugin.js'

type Participant = GroupMetadata['participants'][number]

const PN = '@s.whatsapp.net'

const numOf = (jid: string): string => jid.split('@')[0] ?? jid

/** Semua id yang diketahui milik satu participant (PN, LID, id utama). */
export function idsOf(p: Participant): string[] {
  return [p.id, p.lid, p.phoneNumber]
    .filter((x): x is string => Boolean(x))
    .map((x) => jidNormalizedUser(x))
}

/** Cari participant grup dari kumpulan id (PN/LID). */
export function findParticipant(meta: GroupMetadata, ids: string[]): Participant | null {
  const wanted = new Set(ids.filter(Boolean))
  return (meta.participants as Participant[]).find((p) => idsOf(p).some((x) => wanted.has(x))) ?? null
}

/** "6281234567890" / "+62 812-3456-7890" / "123@s.whatsapp.net" → JID user. */
export function toUserJid(input: string): string | null {
  const raw = input.trim()
  if (!raw) return null
  if (raw.includes('@')) {
    const jid = jidNormalizedUser(raw.replace(/^@/, ''))
    return /^\d+@(s\.whatsapp\.net|lid)$/.test(jid) ? jid : null
  }
  const num = normalizeNumber(raw)
  return num.length >= 8 && num.length <= 15 ? `${num}${PN}` : null
}

/** Id target dari reply/mention, dilengkapi dari metadata grup bila ada. */
export async function resolveTarget(
  ctx: Ctx
): Promise<{ ids: string[]; participant: Participant | null; meta: GroupMetadata | null }> {
  const { m, sock, rt } = ctx
  const ids = new Set<string>()
  if (m.quoted?.sender) ids.add(jidNormalizedUser(m.quoted.sender))
  for (const j of m.mentionedJid) ids.add(jidNormalizedUser(j))
  if (!ids.size) return { ids: [], participant: null, meta: null }

  const meta = ctx.group ?? (m.isGroup ? await rt.groups.get(sock, m.chat).catch(() => null) : null)
  const participant = meta ? findParticipant(meta, [...ids]) : null
  if (participant) for (const id of idsOf(participant)) ids.add(id)
  return { ids: [...ids], participant, meta }
}

function botIds(sock: WASocket): string[] {
  return [sock.user?.id, sock.user?.lid].filter(Boolean).map((x) => jidNormalizedUser(x!))
}

function statusText(status?: string): string {
  switch (status) {
    case '403':
      return 'ditolak WhatsApp (privasi target atau bot bukan admin)'
    case '404':
      return 'target tidak ditemukan'
    case '408':
      return 'target sudah tidak di grup'
    case '409':
      return 'target sudah ada di grup'
    case '500':
      return 'grup penuh'
    default:
      return status ? `kode ${status}` : 'tanpa status'
  }
}

const kick: Command = {
  name: 'kick',
  description: 'Keluarkan anggota dari grup (reply/mention)',
  usage: 'kick (reply/mention)',
  group: true,
  admin: true,
  botAdmin: true,
  async run(ctx) {
    const { sock, m } = ctx
    const { participant } = await resolveTarget(ctx)
    if (!participant) {
      return void (await m.reply('⚠️ Reply atau mention anggota yang mau dikeluarkan (harus anggota grup ini).'))
    }
    const ids = idsOf(participant)
    if (ids.some((id) => botIds(sock).includes(id))) {
      return void (await m.reply('⚠️ Tidak bisa mengeluarkan bot sendiri.'))
    }
    if (participant.admin && !ctx.isOwner) {
      return void (await m.reply('⚠️ Target admin grup. Hanya owner bot yang bisa mengeluarkan admin.'))
    }

    await m.react('⏳')
    const [res] = await sock.groupParticipantsUpdate(m.chat, [participant.id], 'remove')
    const ok = res?.status === '200'
    await m.react(ok ? '✅' : '❌')
    await m.reply(
      ok
        ? `✅ *${numOf(participant.id)}* dikeluarkan dari grup.`
        : `❌ Gagal mengeluarkan *${numOf(participant.id)}*: ${statusText(res?.status)}`
    )
  }
}

const add: Command = {
  name: 'add',
  description: 'Tambahkan orang ke grup',
  usage: 'add <nomor_atau_jid>',
  group: true,
  admin: true,
  botAdmin: true,
  async run(ctx) {
    const { sock, m, args } = ctx
    const jid = toUserJid(args[0] ?? '')
    if (!jid) {
      return void (await m.reply('⚠️ Nomor/JID tidak valid.\nContoh: .add 6281234567890'))
    }

    const meta = ctx.group ?? (await sock.groupMetadata(m.chat).catch(() => null))
    if (meta && findParticipant(meta, [jid])) {
      return void (await m.reply('⚠️ Orang itu sudah ada di grup.'))
    }

    await m.react('⏳')
    const [res] = await sock.groupParticipantsUpdate(m.chat, [jid], 'add')
    if (res?.status === '200') {
      await m.react('✅')
      return void (await m.reply(`✅ *${numOf(jid)}* ditambahkan ke grup.`))
    }

    await m.react('❌')
    if (res?.status === '403') {
      const code = await sock.groupInviteCode(m.chat).catch(() => null)
      return void (await m.reply(
        `⚠️ Tidak bisa menambahkan langsung (privasi target).` +
          (code ? `\nKirim link ini ke dia:\nhttps://chat.whatsapp.com/${code}` : '')
      ))
    }
    await m.reply(`❌ Gagal menambahkan *${numOf(jid)}*: ${statusText(res?.status)}`)
  }
}

const ban: Command = {
  name: 'ban',
  description: 'Ban user: tidak bisa memakai command apa pun',
  usage: 'ban (reply/mention)',
  admin: true,
  async run(ctx) {
    const { rt, m } = ctx
    const { ids } = await resolveTarget(ctx)
    if (!ids.length) return void (await m.reply('⚠️ Reply atau mention user yang mau dibanned.'))

    const pn = ids.find((x) => x.endsWith(PN))
    if (pn && rt.config.owners.some((o) => o.number === numOf(pn))) {
      return void (await m.reply('⚠️ Tidak bisa mem-ban owner bot.'))
    }

    for (const id of ids) banUser(rt.db, id)
    await m.reply(
      `🚫 *${numOf(pn ?? ids[0]!)}* dibanned.\nSemua command dari user ini diabaikan sampai di-unban.`
    )
  }
}

const unban: Command = {
  name: 'unban',
  description: 'Unban user agar bisa memakai command lagi',
  usage: 'unban (reply/mention)',
  admin: true,
  async run(ctx) {
    const { rt, m } = ctx
    const { ids } = await resolveTarget(ctx)
    if (!ids.length) return void (await m.reply('⚠️ Reply atau mention user yang mau di-unban.'))

    const wasBanned = isBanned(rt.db, ids)
    for (const id of ids) unbanUser(rt.db, id)
    const pn = ids.find((x) => x.endsWith(PN))
    await m.reply(
      wasBanned
        ? `✅ *${numOf(pn ?? ids[0]!)}* di-unban. Semua command bisa dipakai lagi.`
        : '⚠️ User itu tidak sedang dibanned.'
    )
  }
}

export const __test = { idsOf, findParticipant, toUserJid, resolveTarget, statusText }

export default definePlugin({ commands: [kick, add, ban, unban] })
