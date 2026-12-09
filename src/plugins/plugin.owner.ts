/**
 * Name : Plugin Manager (owner)
 * Usage : .getplugin .delplugin .addplugin .checkplugin
 */

import { readdirSync } from 'node:fs'
import { readFile, stat, unlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { definePlugin, type Command, type Ctx } from '../core/plugin.js'
import { downloadBuffer, EMPTY_MEDIA, quotedAsWAMessage } from '../core/media.js'
import { languageForFile, languageLabel, renderCodeHtml, sendRichHtml } from '../core/rich.js'
import type { Runtime } from '../core/runtime.js'
import { capitalize, formatBytes } from '../core/utils.js'

/** Folder plugin aktif (src/plugins saat dijalankan dari source). */
const DIR = fileURLToPath(new URL('.', import.meta.url))
const EXT_RE = /\.(ts|js)$/
/** Batas kode yang diterima satu pesan. */
const MAX_CODE = 300_000
/** Batas isi yang dikirim balik oleh .getplugin. */
const MAX_GET = 55_000
/** Jeda menunggu registry hot-reload membaca perubahan file. */
const RELOAD_WAIT = 900

const listFiles = (): string[] =>
  readdirSync(DIR)
    .filter((f) => EXT_RE.test(f) && !f.endsWith('.d.ts'))
    .sort()

const baseName = (file: string) => file.replace(EXT_RE, '')
const categoryOf = (file: string) => {
  const parts = baseName(file).split('.')
  return capitalize(parts[1] ?? parts[0] ?? '')
}

/** Buang prefix command (. ! / #) dan spasi. */
const cleanInput = (raw: string) => raw.trim().replace(/^[^\w_]+/, '')

type Target = { file: string } | { error: string }

/** Cari file plugin dari nama file, nama plugin, atau nama command/alias. */
function resolveTarget(rt: Runtime, raw: string): Target {
  const input = cleanInput(raw)
  if (!input) return { error: 'Sebutkan nama file plugin atau nama command.' }
  const files = listFiles()

  const entry = rt.registry.find(input)
  if (entry) return { file: entry.file }

  if (files.includes(input)) return { file: input }
  for (const ext of ['.ts', '.js']) {
    if (files.includes(input + ext)) return { file: input + ext }
  }

  const wanted = input.toLowerCase()
  const matches = files.filter((f) => {
    const base = baseName(f).toLowerCase()
    const bare = base.replace(/^_/, '')
    const plugin = (base.split('.')[0] ?? base).replace(/^_/, '')
    return base === wanted || bare === wanted || plugin === wanted || base.startsWith(wanted + '.')
  })
  if (matches.length === 1) return { file: matches[0]! }
  if (matches.length > 1) {
    return {
      error: `Nama "${input}" cocok dengan beberapa file:\n${matches.map((f) => `• ${f}`).join('\n')}\nSebutkan nama file lengkapnya.`
    }
  }
  return { error: `Plugin/command "${input}" tidak ditemukan.` }
}

interface SyntaxResult {
  ok: boolean
  message: string
}

/** Cek sintaks TypeScript/JS tanpa menjalankan kode. */
async function syntaxCheck(file: string, code: string): Promise<SyntaxResult> {
  try {
    const mod: any = await import('typescript')
    const ts: any = mod.default ?? mod
    const out = ts.transpileModule(code, {
      fileName: file,
      reportDiagnostics: true,
      compilerOptions: {
        module: ts.ModuleKind.NodeNext,
        target: ts.ScriptTarget.ES2022,
        allowJs: file.endsWith('.js')
      }
    })
    const errors = (out.diagnostics ?? []).filter((d: any) => d.category === ts.DiagnosticCategory.Error)
    if (!errors.length) return { ok: true, message: '✅ valid (sintaks TypeScript)' }
    const first = ts.flattenDiagnosticMessageText(errors[0].messageText, ' ')
    return { ok: false, message: `❌ ${errors.length} error sintaks: ${first}` }
  } catch {
    return { ok: true, message: '⚠️ tidak dicek (typescript tidak tersedia)' }
  }
}

/** Lepas pembungkus ```...``` (mis. hasil salin dari .getplugin). */
function unwrapCode(input: string): string {
  const text = input.trim()
  const lines = text.split('\n')
  const fence = lines.findIndex((l) => l.trim().startsWith('```'))
  if (fence === -1 || fence > 2) return text
  const start = text.indexOf('```')
  const end = text.lastIndexOf('```')
  if (end <= start) return text
  return text
    .slice(start + 3, end)
    .replace(/^[^\n]*\n/, '')
    .trim()
}

/** Tentukan nama file: dari marker `// file: x.ts`, atau dari `name: 'x'`. */
function inferFilename(code: string): string | null {
  const marker =
    /^\s*(?:\/\/|\/\*|#)\s*(?:yh-?md|file|filename|plugin)\s*[:=]\s*([\w.-]+)/im.exec(code)?.[1] ??
    /\bname\s*:\s*['"`]([\w-]+)['"`]/.exec(code)?.[1]
  if (!marker) return null
  let file = marker.trim()
  if (!EXT_RE.test(file)) file += '.ts'
  return /^_?[\w-]+(?:\.[\w-]+)*\.(ts|js)$/.test(file) ? file : null
}

async function waitReload(rt: Runtime, file: string): Promise<number> {
  const count = () => rt.registry.all().filter((e) => e.file === file).length
  if (!rt.config.hotReload) return count()
  await sleep(RELOAD_WAIT)
  return count()
}

const getPlugin: Command = {
  name: 'getplugin',
  description: 'Ambil isi file plugin sebagai blok kode',
  usage: 'getplugin <nama_file|command>',
  owner: true,
  async run({ sock, rt, m, args }: Ctx) {
    const target = resolveTarget(rt, args[0] ?? '')
    if ('error' in target) return void (await m.reply(target.error))
    const code = await readFile(join(DIR, target.file), 'utf8')
    try {
      const language = languageForFile(target.file)
      await sendRichHtml(sock, m.chat, {
        title: `📄 *${target.file}*${code.length > MAX_GET ? ` (dipotong: ${MAX_GET} dari ${code.length} char)` : ''}`,
        html: renderCodeHtml({
          code: code.length > MAX_GET ? code.slice(0, MAX_GET) : code,
          language,
          meta: `${languageLabel(language)} · ${formatBytes(code.length)}`
        }),
        quoted: m.raw
      })
      return
    } catch {
      // gagal kirim kartu AI Rich → lanjut blok kode teks biasa
    }
    const cut = code.length > MAX_GET
    const body = (cut ? code.slice(0, MAX_GET) : code).replace(/```/g, '``\u200b`')
    const note = /```/.test(code) ? '\n_Triple backtick di dalam kode diberi zero-width space agar blok tidak pecah._' : ''
    await m.reply(
      `📄 *${target.file}*${cut ? ` (dipotong: ${MAX_GET} dari ${code.length} char)` : ''}\n\n\`\`\`\n${body}\n\`\`\`${note}`
    )
  }
}

const delPlugin: Command = {
  name: 'delplugin',
  description: 'Hapus file plugin/fitur',
  usage: 'delplugin <nama_file|command>',
  owner: true,
  async run({ rt, m, args }: Ctx) {
    const target = resolveTarget(rt, args[0] ?? '')
    if ('error' in target) return void (await m.reply(target.error))
    if (target.file === rt.registry.find('delplugin')?.file) {
      return void (await m.reply('⚠️ Tidak bisa menghapus plugin yang sedang menjalankan command ini.'))
    }
    const before = rt.registry.all().filter((e) => e.file === target.file).length
    await unlink(join(DIR, target.file))
    const after = await waitReload(rt, target.file)
    await m.reply(
      [
        `🗑️ *${target.file}* dihapus.`,
        `• Command dari file ini sebelum dihapus: ${before}.`,
        rt.config.hotReload
          ? after
            ? `• ⚠️ Masih ada ${after} command terdaftar (nama file/command mungkin dipakai file lain).`
            : '• Registry sudah me-reload.'
          : '• hotReload mati: restart bot agar perubahan berlaku.'
      ].join('\n')
    )
  }
}

const addPlugin: Command = {
  name: 'addplugin',
  description: 'Tambah plugin/fitur baru dari kode',
  usage: 'addplugin <kode>',
  owner: true,
  async run({ sock, rt, m, text }: Ctx) {
    let code = unwrapCode(text)
    if (!code && m.quoted) {
      const doc = m.quoted.message.documentMessage
      if (doc) {
        const buf = await downloadBuffer(sock, quotedAsWAMessage(m), {
          ...EMPTY_MEDIA,
          mediaObj: doc,
          dlType: 'document'
        })
        code = unwrapCode(buf?.toString('utf8') ?? '')
      } else {
        code = unwrapCode(m.quoted.text)
      }
    }
    if (!code) {
      return void (await m.reply(
        'Kirim kodenya: `.addplugin <kode>`, atau reply file .ts / teks kode.\nNama file diambil dari `// file: nama.kategori.ts` atau `name: \'command\'`.'
      ))
    }
    if (code.length > MAX_CODE) {
      return void (await m.reply(`❌ Kode terlalu panjang (${code.length} char, maks ${MAX_CODE}).`))
    }
    if (!/export\s+default/.test(code) || !/commands\s*:/.test(code)) {
      return void (await m.reply('❌ Kode harus punya `export default` dan `commands: [...]` (definePlugin).'))
    }
    const file = inferFilename(code)
    if (!file) {
      return void (await m.reply(
        '❌ Nama file tidak bisa ditentukan. Tambahkan baris di awal kode:\n`// file: nama.kategori.ts`\natau sertakan `name: \'command\'` di command.'
      ))
    }
    if (listFiles().includes(file)) {
      return void (await m.reply(`❌ *${file}* sudah ada. Hapus dulu: .delplugin ${file}`))
    }
    const syntax = await syntaxCheck(file, code)
    if (!syntax.ok) return void (await m.reply(`❌ Kode tidak valid.\n${syntax.message}`))

    await writeFile(join(DIR, file), code.endsWith('\n') ? code : code + '\n', 'utf8')
    await waitReload(rt, file)
    const entries = rt.registry.all().filter((e) => e.file === file)
    await m.reply(
      [
        `✅ *${file}* ditambahkan.`,
        `• Kategori: ${categoryOf(file)}`,
        entries.length
          ? `• Command : ${entries.map((e) => `.${e.command.name}`).join(', ')}`
          : '• Command : belum ada yang terdaftar',
        entries.length
          ? '• Status  : termuat di registry.'
          : rt.config.hotReload
            ? '• ⚠️ Belum termuat. Cek log bot: bisa jadi ada error impor/tipe.'
            : '• hotReload mati: restart bot agar berlaku.',
        `• Sintaks : ${syntax.message}`
      ].join('\n')
    )
  }
}

const checkPlugin: Command = {
  name: 'checkplugin',
  description: 'Cek plugin ada, valid, dan termuat',
  usage: 'checkplugin <nama_file|command>',
  owner: true,
  async run({ rt, m, args }: Ctx) {
    const target = resolveTarget(rt, args[0] ?? '')
    if ('error' in target) return void (await m.reply(target.error))
    const file = target.file
    let size = 0
    let mtime = new Date(0)
    try {
      const info = await stat(join(DIR, file))
      size = info.size
      mtime = info.mtime
    } catch {
      return void (await m.reply(`❌ File *${file}* tidak ada.`))
    }
    const code = await readFile(join(DIR, file), 'utf8')
    const entries = rt.registry.all().filter((e) => e.file === file)
    const stealth = file.startsWith('_')
    const syntax = await syntaxCheck(file, code)
    const hasDefault = /export\s+default/.test(code)
    const clashes = entries.filter((e) => rt.registry.find(e.command.name)?.file !== file)

    const lines = [
      `🔍 *${file}*`,
      `• File    : ada (${formatBytes(size)}, diubah ${mtime.toISOString().slice(0, 16).replace('T', ' ')} UTC)`,
      `• Kategori: ${categoryOf(file)}${stealth ? ' (stealth)' : ''}`,
      `• Export  : ${hasDefault ? '✅ ada default export' : '❌ tidak ada export default'}`,
      `• Sintaks : ${syntax.message}`,
      entries.length
        ? `• Command : ${entries.map((e) => `.${e.command.name}`).join(', ')}`
        : stealth
          ? '• Command : - (stealth, memang tidak didaftarkan)'
          : '• Command : ⚠️ tidak ada yang terdaftar',
      entries.length
        ? '• Status  : ✅ termuat di registry'
        : stealth
          ? '• Status  : ℹ️ stealth (file tetap dimuat, command disembunyikan)'
          : '• Status  : ⚠️ belum termuat / gagal dimuat (cek log bot)'
    ]
    if (clashes.length) {
      lines.push(`• Bentrok : ⚠️ ${clashes.map((e) => e.command.name).join(', ')} juga dipakai file lain`)
    }
    await m.reply(lines.join('\n'))
  }
}

export default definePlugin({ commands: [getPlugin, delPlugin, addPlugin, checkPlugin] })

export const __test = { resolveTarget, inferFilename, unwrapCode, syntaxCheck }
