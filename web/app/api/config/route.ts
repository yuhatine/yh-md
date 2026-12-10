import { NextResponse } from 'next/server'
import { errorMessage, fail, guard } from '@/lib/api'
import { botDbPath, listSettings, writeSetting } from '@/lib/botdb'
import { readBotConfig, restoreBotConfig, saveBotConfig, checkConfig } from '@/lib/config-file'

/** Key settings yang boleh diubah dari Advanced Settings (selain ban/welcome). */
const EDITABLE = new Set(['mode', 'limit:default'])

interface SettingRow {
  key: string
  value: string | null
  category: 'runtime' | 'ban' | 'welcome' | 'goodbye' | 'limit' | 'other'
}

function categorize(key: string): SettingRow['category'] {
  if (key === 'mode' || key === 'limit:default') return 'runtime'
  if (key.startsWith('ban:user:')) return 'ban'
  if (key.startsWith('welcome:')) return 'welcome'
  if (key.startsWith('goodbye:')) return 'goodbye'
  if (key.startsWith('limit:user:')) return 'limit'
  return 'other'
}

export async function GET() {
  const denied = await guard('settings')
  if (denied) return denied
  try {
    const config = await readBotConfig()
    const settings: SettingRow[] = listSettings('').map((s) => ({
      key: s.key,
      value: s.value,
      category: categorize(s.key)
    }))
    return NextResponse.json({ dbPath: botDbPath(), config, settings })
  } catch (err) {
    return fail(errorMessage(err), 500)
  }
}

export async function POST(req: Request) {
  const denied = await guard('settings')
  if (denied) return denied

  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null
  if (!body) return fail('Body tidak valid.')

  try {
    switch (body.kind) {
      case 'config-check': {
        const content = typeof body.content === 'string' ? body.content : ''
        const result = await checkConfig(content)
        return NextResponse.json(result, { status: result.ok ? 200 : 422 })
      }
      case 'config-save': {
        const content = typeof body.content === 'string' ? body.content : ''
        const result = await saveBotConfig(content)
        if (!result.ok) return NextResponse.json(result, { status: 422 })
        return NextResponse.json({ ...result, message: 'Config tersimpan. Restart bot agar berlaku.' })
      }
      case 'config-restore': {
        await restoreBotConfig()
        return NextResponse.json({ ok: true, message: 'Config dipulihkan dari backup. Restart bot agar berlaku.' })
      }
      case 'setting': {
        const key = typeof body.key === 'string' ? body.key : ''
        if (!EDITABLE.has(key)) return fail(`Setting "${key}" tidak bisa diubah di sini.`)
        if (body.value === null) {
          writeSetting(key, null)
          return NextResponse.json({ ok: true })
        }
        const value = String(body.value ?? '').trim()
        if (key === 'mode' && value !== 'public' && value !== 'self') return fail('Mode harus public atau self.')
        if (key === 'limit:default') {
          const n = Number(value)
          if (!Number.isFinite(n) || n < 1) return fail('Limit minimal 1.')
          writeSetting(key, String(Math.floor(n)))
          return NextResponse.json({ ok: true })
        }
        writeSetting(key, value)
        return NextResponse.json({ ok: true })
      }
      case 'setting-delete': {
        const key = typeof body.key === 'string' ? body.key : ''
        if (!key) return fail('Key wajib diisi.')
        if (key === 'mode' || key === 'limit:default') return fail('Gunakan form untuk mengubah setting ini.')
        writeSetting(key, null)
        return NextResponse.json({ ok: true })
      }
      default:
        return fail('Jenis aksi tidak dikenal.')
    }
  } catch (err) {
    return fail(errorMessage(err), 500)
  }
}
