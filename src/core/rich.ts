/**
 * Pesan "AI Rich" ala Meta AI: botForwardedMessage → richResponseMessage.
 * Kartu HTML dirender client WhatsApp lewat primitive GenAIaeacdsnwHtmlPrimitive.
 */

import { randomBytes, randomUUID } from 'node:crypto'
import hljs from 'highlight.js'
import { proto, type WASocket } from 'baileys'

/** JID bot di metadata forwarded-AI (metadata kosmetik, pola yang dipakai bot lain). */
const AI_BOT_JID = '259786046210223@bot'

/** Batas ukuran HTML; di atas ini kode dikirim tanpa pewarnaan. */
const MAX_HIGHLIGHT = 400_000

/** Tema highlight.js ringkas, ikut warna dark mode WhatsApp. */
const THEME = [
  '.hljs{color:#e6edf3}',
  '.hljs-comment,.hljs-quote{color:#8b949e;font-style:italic}',
  '.hljs-keyword,.hljs-selector-tag,.hljs-doctag,.hljs-template-tag{color:#ff7b72}',
  '.hljs-string,.hljs-regexp,.hljs-char.escape_,.hljs-template-variable{color:#a5d6ff}',
  '.hljs-number,.hljs-literal,.hljs-meta{color:#79c0ff}',
  '.hljs-title,.hljs-title.function_,.hljs-title.class_,.hljs-section{color:#d2a8ff}',
  '.hljs-attr,.hljs-attribute,.hljs-variable,.hljs-built_in,.hljs-type{color:#ffa657}',
  '.hljs-property,.hljs-selector-id,.hljs-selector-class{color:#79c0ff}',
  '.hljs-params{color:#e6edf3}',
  '.hljs-punctuation{color:#c9d1d9}',
  '.hljs-tag{color:#7ee787}'
].join('')

const EXT_LANGUAGE: Record<string, string> = {
  ts: 'typescript',
  mts: 'typescript',
  cts: 'typescript',
  js: 'javascript',
  mjs: 'javascript',
  cjs: 'javascript',
  json: 'json',
  py: 'python',
  sh: 'bash',
  bash: 'bash',
  md: 'markdown',
  yaml: 'yaml',
  yml: 'yaml',
  css: 'css',
  html: 'xml'
}

const LANGUAGE_LABEL: Record<string, string> = {
  typescript: 'TypeScript',
  javascript: 'JavaScript',
  json: 'JSON',
  python: 'Python',
  bash: 'Shell',
  markdown: 'Markdown',
  yaml: 'YAML',
  css: 'CSS',
  xml: 'HTML',
  plaintext: 'Teks'
}

const escapeHtml = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/** Bahasa highlight.js dari ekstensi file. */
export function languageForFile(file: string): string {
  const ext = file.split('.').pop()?.toLowerCase() ?? ''
  return EXT_LANGUAGE[ext] ?? 'plaintext'
}

/** Label bahasa yang enak dibaca. */
export function languageLabel(language: string): string {
  return LANGUAGE_LABEL[language] ?? language
}

export interface CodeHtmlOptions {
  code: string
  language?: string
  /** keterangan kecil di atas blok kode, mis. "TypeScript · 10.7 KB · 312 baris" */
  meta?: string
}

/** Render kode jadi HTML berwarna (highlight.js), siap dikirim sebagai kartu AI Rich. */
export function renderCodeHtml({ code, language = 'typescript', meta }: CodeHtmlOptions): string {
  const lang = hljs.getLanguage(language) ? language : 'plaintext'
  let body = hljs.highlight(code, { language: lang, ignoreIllegals: true }).value
  if (body.length > MAX_HIGHLIGHT) body = `<span class="hljs">${escapeHtml(code)}</span>`

  const header = meta
    ? `<div style="display:flex;justify-content:space-between;gap:12px;align-items:center;padding:0 2px 8px;color:#8696a0;font-size:11px;"><span>${escapeHtml(meta)}</span></div>`
    : ''

  return (
    `<style>${THEME}</style>` +
    `<div style="background:#0b141a;border:1px solid #ffffff14;border-radius:12px;padding:12px;overflow-x:auto;` +
    `font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:12.5px;line-height:1.5;">` +
    header +
    `<div style="white-space:pre;color:#e6edf3;">${body}</div>` +
    `</div>`
  )
}

export interface RichHtmlOptions {
  /** teks singkat di atas kartu HTML (markdown WhatsApp) */
  title?: string
  /** isi HTML yang dirender client */
  html: string
  /** pesan yang dikutip, opsional */
  quoted?: { key?: proto.IMessageKey | null; message?: proto.IMessage | null }
  /** teks kecil di bawah pesan */
  disclaimer?: string
}

/** Susun proto pesan AI Rich berisi satu kartu HTML. */
export function buildRichHtmlContent({ title, html, quoted, disclaimer }: RichHtmlOptions): proto.IMessage {
  const responseId = randomUUID()
  const payload = {
    response_id: responseId,
    sections: [
      {
        view_model: {
          primitive: {
            __typename: 'GenAIaeacdsnwHtmlPrimitive',
            payload: html,
            trusted_sources: []
          },
          __typename: 'GenAISingleLayoutViewModel'
        }
      }
    ]
  }

  const contextInfo: proto.IContextInfo = {}
  if (quoted?.key) {
    contextInfo.stanzaId = quoted.key.id
    contextInfo.participant = quoted.key.participant ?? quoted.key.remoteJid
    if (quoted.message) contextInfo.quotedMessage = quoted.message
  }
  contextInfo.forwardingScore = 2
  contextInfo.isForwarded = true
  contextInfo.forwardedAiBotMessageInfo = { botJid: AI_BOT_JID }
  contextInfo.forwardOrigin = proto.ContextInfo.ForwardOrigin.META_AI
  contextInfo.botMessageSharingInfo = {
    botEntryPointOrigin: proto.BotMetricsEntryPoint.FAVICON,
    forwardScore: 2
  }

  return {
    messageContextInfo: {
      threadId: [],
      deviceListMetadata: {
        senderKeyIndexes: [],
        recipientKeyIndexes: [],
        recipientKeyHash: Buffer.alloc(0),
        recipientTimestamp: Math.floor(Date.now() / 1000)
      },
      deviceListMetadataVersion: 2,
      messageSecret: randomBytes(32),
      botMetadata: {
        messageDisclaimerText: disclaimer ?? '',
        botResponseId: responseId
      }
    },
    botForwardedMessage: {
      message: {
        richResponseMessage: {
          messageType: proto.AIRichResponseMessageType.AI_RICH_RESPONSE_TYPE_STANDARD,
          submessages: title
            ? [{ messageType: proto.AIRichResponseSubMessageType.AI_RICH_RESPONSE_TEXT, messageText: title }]
            : [],
          unifiedResponse: { data: Buffer.from(JSON.stringify(payload)) },
          contextInfo
        }
      }
    }
  }
}

/** Kirim kartu HTML sebagai pesan AI Rich. */
export async function sendRichHtml(sock: WASocket, jid: string, options: RichHtmlOptions): Promise<void> {
  await sock.relayMessage(jid, buildRichHtmlContent(options), {})
}
