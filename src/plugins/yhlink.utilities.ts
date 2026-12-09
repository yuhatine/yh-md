/**
 * Name : YhLink
 * Usage : .yhlink <url>
 * API : https://ln.yuhatine.cyou/v1/create
 */

import { definePlugin, type Ctx } from '../core/plugin.js'

const API = 'https://ln.yuhatine.cyou/v1/create'

export interface ShortenResult {
  result: string
  id: string
}

/** Pendekkan URL lewat API YhLink. */
export async function shortenUrl(url: string, fetchFn: typeof fetch = fetch): Promise<ShortenResult> {
  const res = await fetchFn(API, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url, short: true }),
    signal: AbortSignal.timeout(15_000)
  })
  const data = (await res.json().catch(() => null)) as
    | { result?: string; id?: string; msg?: string; error?: string }
    | null

  if (!res.ok || !data?.result) {
    throw new Error(data?.msg || data?.error || `HTTP ${res.status}`)
  }
  return { result: data.result, id: data.id ?? '' }
}

export const __test = { shortenUrl }

export default definePlugin({
  commands: [
    {
      name: 'yhlink',
      aliases: ['short', 'pendek'],
      description: 'Pendekkan URL dengan YhLink',
      usage: 'yhlink <url>',
      async run({ m, args }: Ctx) {
        const url = args[0]?.trim()
        if (!url) {
          await m.reply(`🔗 *YHLINK*\n\nPenggunaan: .yhlink <url>\nContoh: .yhlink https://example.com/artikel-panjang`)
          return
        }
        if (!/^https?:\/\/\S+$/i.test(url)) {
          await m.reply('❌ URL harus diawali http:// atau https://')
          return
        }

        await m.react('⏳')
        try {
          const short = await shortenUrl(url)
          await m.react('✅')
          await m.reply(`🔗 ${short.result}`)
        } catch (err) {
          await m.react('❌')
          await m.reply(`❌ Gagal memendekkan URL:\n${(err as Error).message}`)
        }
      }
    }
  ]
})
