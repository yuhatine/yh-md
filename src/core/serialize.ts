import {
  getContentType,
  jidNormalizedUser,
  isJidGroup,
  normalizeMessageContent,
  type AnyMessageContent,
  type MiscMessageGenerationOptions,
  type proto,
  type WAMessage,
  type WASocket
} from 'baileys'
import { jidToNumber } from './utils.js'

export interface QuotedMsg {
  id: string
  sender: string
  key: proto.IMessageKey
  /** isi pesan yang sudah di-unwrap (ephemeral / view once dibuka) */
  message: proto.IMessage
  /** pesan quoted apa adanya (wrapper view once masih utuh) */
  raw: proto.IMessage
  type: string
  text: string
}

export interface Msg {
  raw: WAMessage
  key: proto.IMessageKey
  id: string
  chat: string
  isGroup: boolean
  fromMe: boolean
  pushName: string
  /** identitas pengirim terbaik (utamakan nomor / PN) */
  sender: string
  /** semua id pengirim yang diketahui (PN + LID) */
  senderIds: string[]
  /** nomor telepon pengirim jika diketahui, '' jika tidak */
  senderNumber: string
  timestamp: number
  type: string
  text: string
  quoted: QuotedMsg | null
  /** user yang di-mention di pesan (id ternormalisasi) */
  mentionedJid: string[]
  reply: (text: string) => Promise<WAMessage | undefined>
  send: (content: AnyMessageContent, options?: MiscMessageGenerationOptions) => Promise<WAMessage | undefined>
  react: (emoji: string) => Promise<void>
}

const PN = '@s.whatsapp.net'
const LID = '@lid'

type KeyWithAlt = proto.IMessageKey & { remoteJidAlt?: string | null; participantAlt?: string | null }
type LidMapping = { getPNForLID?: (lid: string) => Promise<string | null | undefined> }

function extractInteractiveId(c: proto.IMessage): string | undefined {
  const res = c.interactiveResponseMessage
  const paramsJson = res?.nativeFlowResponseMessage?.paramsJson
  if (paramsJson) {
    try {
      const params = JSON.parse(paramsJson) as { id?: unknown }
      if (typeof params.id === 'string') return params.id
    } catch {
      // paramsJson rusak → pakai body di bawah
    }
  }
  // sebagian client hanya mengirim teks pilihan di body
  return res?.body?.text || undefined
}

function extractText(c: proto.IMessage | undefined): string {
  if (!c) return ''
  return (
    c.conversation ??
    c.extendedTextMessage?.text ??
    c.imageMessage?.caption ??
    c.videoMessage?.caption ??
    c.documentMessage?.caption ??
    c.buttonsResponseMessage?.selectedButtonId ??
    c.listResponseMessage?.singleSelectReply?.selectedRowId ??
    c.templateButtonReplyMessage?.selectedId ??
    extractInteractiveId(c) ??
    ''
  )
}

async function lidToPn(sock: WASocket, lid: string): Promise<string | null> {
  try {
    const mapping = (sock.signalRepository as unknown as { lidMapping?: LidMapping } | undefined)?.lidMapping
    return (await mapping?.getPNForLID?.(lid)) ?? null
  } catch {
    return null
  }
}

export async function serialize(sock: WASocket, raw: WAMessage): Promise<Msg | null> {
  const key = raw.key
  if (!key.remoteJid || !raw.message) return null

  const chat = key.remoteJid
  const isGroup = isJidGroup(chat) === true
  const fromMe = Boolean(key.fromMe)
  const k = key as KeyWithAlt

  // --- identitas pengirim (Baileys 7: bisa LID, alternatifnya PN) ---
  const primary = fromMe ? sock.user?.id : isGroup ? key.participant : chat
  const alt = fromMe ? sock.user?.lid : isGroup ? k.participantAlt : k.remoteJidAlt
  const ids = [primary, alt]
    .filter((x): x is string => Boolean(x))
    .map((x) => jidNormalizedUser(x))
  let pn = ids.find((x) => x.endsWith(PN))
  const lid = ids.find((x) => x.endsWith(LID))
  if (!pn && lid) pn = (await lidToPn(sock, lid)) ?? undefined
  if (pn && !ids.includes(pn)) ids.push(pn)
  const sender = pn ?? ids[0] ?? ''

  // --- isi pesan ---
  const content = normalizeMessageContent(raw.message)
  const type = getContentType(content) ?? ''
  const text = extractText(content)
  const ctxInfo = (content?.[type as keyof proto.IMessage] as { contextInfo?: proto.IContextInfo } | undefined)
    ?.contextInfo

  let quoted: QuotedMsg | null = null
  if (ctxInfo?.quotedMessage && ctxInfo.stanzaId) {
    const qContent = normalizeMessageContent(ctxInfo.quotedMessage)
    if (qContent) {
      const qSender = ctxInfo.participant ? jidNormalizedUser(ctxInfo.participant) : chat
      const botIds = [sock.user?.id, sock.user?.lid].filter(Boolean).map((x) => jidNormalizedUser(x!))
      quoted = {
        id: ctxInfo.stanzaId,
        sender: qSender,
        key: {
          remoteJid: chat,
          id: ctxInfo.stanzaId,
          fromMe: botIds.includes(qSender),
          participant: isGroup ? ctxInfo.participant : undefined
        },
        message: qContent,
        raw: ctxInfo.quotedMessage,
        type: getContentType(qContent) ?? '',
        text: extractText(qContent)
      }
    }
  }

  const send: Msg['send'] = (c, o) => sock.sendMessage(chat, c, o)

  return {
    raw,
    key,
    id: key.id ?? '',
    chat,
    isGroup,
    fromMe,
    pushName: raw.pushName ?? '',
    sender,
    senderIds: ids,
    senderNumber: pn ? jidToNumber(pn) : '',
    timestamp: Number(raw.messageTimestamp ?? 0),
    type,
    text,
    quoted,
    mentionedJid: (ctxInfo?.mentionedJid ?? [])
      .filter((x): x is string => Boolean(x))
      .map((x) => jidNormalizedUser(x)),
    send,
    reply: (t) => send({ text: t }, { quoted: raw }),
    react: async (emoji) => {
      await send({ react: { text: emoji, key } })
    }
  }
}
