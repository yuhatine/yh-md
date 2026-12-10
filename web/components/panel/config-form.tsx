'use client'

import { useEffect, useRef, useState } from 'react'
import { Plus, RotateCcw, Save, Trash2, Undo2 } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import { api } from '@/lib/client'
import { cn } from '@/lib/utils'
import type { BotConfigValues } from '@/lib/types'

const LOG_LEVELS = ['silent', 'fatal', 'error', 'warn', 'info', 'debug', 'trace'] as const
const BROWSER_PLATFORMS = ['ubuntu', 'macOS', 'windows', 'baileys'] as const

const MESSAGE_FIELDS: { key: string; label: string; hint?: string; long?: boolean }[] = [
  { key: 'ownerOnly', label: 'Khusus owner' },
  { key: 'groupOnly', label: 'Khusus grup' },
  { key: 'privateOnly', label: 'Khusus chat pribadi' },
  { key: 'adminOnly', label: 'Khusus admin grup' },
  { key: 'botAdminOnly', label: 'Bot bukan admin' },
  { key: 'cooldown', label: 'Cooldown', hint: 'Pakai {s} untuk sisa detik.', long: true },
  { key: 'limit', label: 'Limit habis', hint: 'Pakai {limit} dan {s}.', long: true },
  { key: 'error', label: 'Error umum', long: true },
  { key: 'banned', label: 'User dibanned' }
]

function Field({
  label,
  hint,
  className,
  children
}: {
  label: string
  hint?: string
  className?: string
  children: React.ReactNode
}) {
  return (
    <div className={cn('space-y-1.5', className)}>
      <Label>{label}</Label>
      {children}
      {hint ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
    </div>
  )
}

function Section({ title, desc, children }: { title: string; desc?: string; children: React.ReactNode }) {
  return (
    <div className="space-y-3 rounded-lg border p-3 sm:p-4">
      <div>
        <h3 className="text-sm font-medium">{title}</h3>
        {desc ? <p className="text-xs text-muted-foreground">{desc}</p> : null}
      </div>
      <div className="space-y-3">{children}</div>
    </div>
  )
}

function ToggleField({
  label,
  hint,
  checked,
  onChange
}: {
  label: string
  hint?: string
  checked: boolean
  onChange: (v: boolean) => void
}) {
  return (
    <div className="flex items-center justify-between gap-3 rounded-md border px-3 py-2">
      <div className="space-y-0.5">
        <Label>{label}</Label>
        {hint ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
      </div>
      <Switch checked={checked} onCheckedChange={onChange} />
    </div>
  )
}

/** Input untuk daftar string (prefix, dsb.): diketik bebas, dipecah saat blur. */
function StringListInput({
  value,
  onChange,
  placeholder
}: {
  value: string[]
  onChange: (v: string[]) => void
  placeholder?: string
}) {
  const [text, setText] = useState(value.join(' '))
  useEffect(() => setText(value.join(' ')), [value])
  return (
    <Input
      value={text}
      placeholder={placeholder}
      onChange={(e) => setText(e.target.value)}
      onBlur={() => onChange(text.split(/[\s,]+/).filter(Boolean))}
    />
  )
}

interface ConfigFormProps {
  initial: BotConfigValues
  configError: string | null
  onSaved: () => Promise<void>
}

export function ConfigForm({ initial, configError, onSaved }: ConfigFormProps) {
  const [v, setV] = useState<BotConfigValues>(initial)
  const [busy, setBusy] = useState('')
  const [notice, setNotice] = useState('')
  const [details, setDetails] = useState('')
  const initialRef = useRef(initial)

  // sinkron hanya jika tidak ada perubahan yang belum disimpan
  useEffect(() => {
    setV((cur) => (JSON.stringify(cur) === JSON.stringify(initialRef.current) ? initial : cur))
    initialRef.current = initial
  }, [initial])

  const dirty = JSON.stringify(v) !== JSON.stringify(initial)

  function set<K extends keyof BotConfigValues>(key: K, value: BotConfigValues[K]) {
    setV((cur) => ({ ...cur, [key]: value }))
  }

  async function save() {
    setBusy('save')
    setNotice('')
    setDetails('')
    try {
      const res = await fetch('/api/config', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ kind: 'config-save', values: v })
      })
      const data = (await res.json()) as { ok?: boolean; output?: string; message?: string; error?: string }
      if (!res.ok || !data.ok) {
        setNotice(data.error ?? 'Config tidak tersimpan.')
        setDetails(data.output ?? '')
      } else {
        setNotice(data.message ?? 'Config tersimpan.')
        await onSaved()
      }
    } catch (err) {
      setNotice((err as Error).message)
    } finally {
      setBusy('')
    }
  }

  async function restore() {
    if (!window.confirm('Pulihkan yhmd.config.ts dari backup .bak terakhir?')) return
    setBusy('restore')
    setNotice('')
    setDetails('')
    try {
      await api('/api/config', { method: 'POST', body: JSON.stringify({ kind: 'config-restore' }) })
      setNotice('Config dipulihkan dari backup .bak. Restart bot agar berlaku.')
      await onSaved()
    } catch (err) {
      setNotice((err as Error).message)
    } finally {
      setBusy('')
    }
  }

  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 space-y-0">
        <div>
          <CardTitle className="text-base">Konfigurasi Bot</CardTitle>
          <CardDescription>
            Semua opsi <span className="font-mono">yhmd.config.ts</span> sebagai form. Simpan divalidasi TypeScript
            dan backup sebelumnya disimpan ke <span className="font-mono">yhmd.config.ts.bak</span>.
          </CardDescription>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {dirty ? <Badge variant="secondary">belum disimpan</Badge> : <Badge variant="outline">tersimpan</Badge>}
          <Button size="sm" variant="ghost" disabled={busy !== '' || !dirty} onClick={() => setV(initial)}>
            <Undo2 className="size-4" /> Reset
          </Button>
          <Button size="sm" variant="ghost" disabled={busy !== ''} onClick={() => void restore()}>
            <RotateCcw className={`size-4 ${busy === 'restore' ? 'animate-spin' : ''}`} /> Restore .bak
          </Button>
          <Button size="sm" disabled={busy !== '' || !dirty || Boolean(configError)} onClick={() => void save()}>
            <Save className="size-4" /> {busy === 'save' ? 'Menyimpan…' : 'Simpan'}
          </Button>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        {configError ? (
          <div className="rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm">{configError}</div>
        ) : null}
        {notice ? <p className="text-sm text-muted-foreground">{notice}</p> : null}
        {details ? (
          <pre className="max-h-48 overflow-auto whitespace-pre-wrap rounded-md border bg-muted/40 p-2 text-xs">
            {details}
          </pre>
        ) : null}

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <Section title="Bot & Pairing" desc="Identitas bot dan cara login WhatsApp.">
            <Field label="Nama bot">
              <Input value={v.bot.name} onChange={(e) => set('bot', { ...v.bot, name: e.target.value })} />
            </Field>
            <Field label="Nomor bot" hint="Format internasional tanpa +, mis. 6281234567890.">
              <Input value={v.bot.number} onChange={(e) => set('bot', { ...v.bot, number: e.target.value })} />
            </Field>
            <Field label="Tipe pairing">
              <Select
                value={v.pairing.type}
                options={[
                  { value: 'qr', label: 'QR (scan di terminal)' },
                  { value: 'code', label: 'Pairing code (via nomor bot)' }
                ]}
                onChange={(x) => set('pairing', { ...v.pairing, type: x as 'qr' | 'code' })}
              />
            </Field>
            <Field label="Pairing code custom" hint="Opsional, tepat 8 karakter A-Z / 0-9.">
              <Input
                value={v.pairing.customCode}
                maxLength={8}
                disabled={v.pairing.type !== 'code'}
                placeholder="opsional"
                onChange={(e) => set('pairing', { ...v.pairing, customCode: e.target.value.toUpperCase() })}
              />
            </Field>
          </Section>

          <Section title="Perilaku" desc="Mode, cooldown, dan prefix command.">
            <Field label="Mode bot">
              <Select
                value={v.mode}
                options={[
                  { value: 'public', label: 'Public (semua orang)' },
                  { value: 'self', label: 'Self (hanya owner)' }
                ]}
                onChange={(x) => set('mode', x as 'public' | 'self')}
              />
            </Field>
            <Field label="Prefix command" hint="Pisahkan dengan spasi, mis. . ! /">
              <StringListInput value={v.prefixes} onChange={(p) => set('prefixes', p)} placeholder=". ! /" />
            </Field>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Cooldown default (ms)">
                <Input
                  type="number"
                  min={0}
                  value={v.cooldownMs}
                  onChange={(e) => set('cooldownMs', Number(e.target.value))}
                />
              </Field>
              <Field label="Timezone">
                <Input value={v.timezone} onChange={(e) => set('timezone', e.target.value)} />
              </Field>
            </div>
          </Section>

          <Section title="Koneksi & Browser" desc="Perangkat tertaut, versi WA, dan log.">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Platform browser">
                <Select
                  value={v.browser.platform}
                  options={BROWSER_PLATFORMS.map((p) => ({ value: p, label: p }))}
                  onChange={(x) =>
                    set('browser', { ...v.browser, platform: x as BotConfigValues['browser']['platform'] })
                  }
                />
              </Field>
              <Field label="Nama browser">
                <Input value={v.browser.name} onChange={(e) => set('browser', { ...v.browser, name: e.target.value })} />
              </Field>
            </div>
            <Field label="Versi WA" hint="Kosongkan = otomatis. Contoh manual: 2.3000.1027934701">
              <Input value={v.waVersion} onChange={(e) => set('waVersion', e.target.value)} placeholder="otomatis" />
            </Field>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Log level bot">
                <Select
                  value={v.logLevel}
                  options={LOG_LEVELS.map((l) => ({ value: l, label: l }))}
                  onChange={(x) => set('logLevel', x)}
                />
              </Field>
              <Field label="Log level Baileys">
                <Select
                  value={v.baileysLogLevel}
                  options={LOG_LEVELS.map((l) => ({ value: l, label: l }))}
                  onChange={(x) => set('baileysLogLevel', x)}
                />
              </Field>
            </div>
          </Section>

          <Section title="Path Data" desc="Lokasi database bot dan sesi WhatsApp.">
            <Field label="Database">
              <Input value={v.paths.database} onChange={(e) => set('paths', { ...v.paths, database: e.target.value })} />
            </Field>
            <Field label="Auth / sesi WhatsApp">
              <Input value={v.paths.auth} onChange={(e) => set('paths', { ...v.paths, auth: e.target.value })} />
            </Field>
            <p className="text-xs text-muted-foreground">
              Relatif terhadap root proyek. Ganti path berarti bot memakai database/sesi baru saat restart.
            </p>
          </Section>

          <Section title="Owner" desc="Nomor yang punya akses penuh. Akun bot sendiri selalu dianggap owner.">
            <div className="space-y-2">
              {v.owners.map((o, i) => (
                <div key={i} className="grid grid-cols-1 gap-2 sm:grid-cols-[10rem_1fr_auto] sm:items-center">
                  <Input
                    value={o.name}
                    placeholder="Nama"
                    onChange={(e) =>
                      set(
                        'owners',
                        v.owners.map((x, j) => (j === i ? { ...x, name: e.target.value } : x))
                      )
                    }
                  />
                  <Input
                    value={o.number}
                    placeholder="6281234567890"
                    onChange={(e) =>
                      set(
                        'owners',
                        v.owners.map((x, j) => (j === i ? { ...x, number: e.target.value } : x))
                      )
                    }
                  />
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    title="Hapus owner"
                    className="justify-self-end sm:justify-self-auto"
                    onClick={() => set('owners', v.owners.filter((_, j) => j !== i))}
                  >
                    <Trash2 className="size-4" />
                  </Button>
                </div>
              ))}
              {!v.owners.length ? (
                <p className="text-xs text-muted-foreground">Belum ada owner. Minimal satu owner wajib diisi.</p>
              ) : null}
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => set('owners', [...v.owners, { name: '', number: '' }])}
              >
                <Plus className="size-4" /> Tambah owner
              </Button>
            </div>
          </Section>

          <Section title="Toggle" desc="Saklar perilaku bot.">
            <div className="grid gap-2 sm:grid-cols-2">
              <ToggleField
                label="Auto read"
                hint="Tandai pesan masuk sudah dibaca"
                checked={v.autoRead}
                onChange={(x) => set('autoRead', x)}
              />
              <ToggleField
                label="Selalu online"
                checked={v.alwaysOnline}
                onChange={(x) => set('alwaysOnline', x)}
              />
              <ToggleField
                label="Notifikasi owner saat start"
                checked={v.notifyOwnerOnStart}
                onChange={(x) => set('notifyOwnerOnStart', x)}
              />
              <ToggleField label="Hot reload plugin" checked={v.hotReload} onChange={(x) => set('hotReload', x)} />
              <ToggleField label="Welcome grup" checked={v.welcome} onChange={(x) => set('welcome', x)} />
              <ToggleField label="Goodbye grup" checked={v.goodbye} onChange={(x) => set('goodbye', x)} />
            </div>
          </Section>

          <Section title="Pesan Bot" desc="Teks balasan untuk kondisi tertentu. Bisa diubah bahasanya di sini.">
            <div className="grid gap-3 sm:grid-cols-2">
              {MESSAGE_FIELDS.map((m) => (
                <Field key={m.key} label={m.label} hint={m.hint} className={m.long ? 'sm:col-span-2' : undefined}>
                  {m.long ? (
                    <Textarea
                      rows={2}
                      value={v.messages[m.key] ?? ''}
                      onChange={(e) => set('messages', { ...v.messages, [m.key]: e.target.value })}
                    />
                  ) : (
                    <Input
                      value={v.messages[m.key] ?? ''}
                      onChange={(e) => set('messages', { ...v.messages, [m.key]: e.target.value })}
                    />
                  )}
                </Field>
              ))}
            </div>
          </Section>
        </div>

        <p className="text-xs text-muted-foreground">
          Menyimpan dari form menulis ulang file config (komentar di dalam objek config diganti). Perubahan berlaku
          setelah bot di-restart (Dashboard → Restart).
        </p>
      </CardContent>
    </Card>
  )
}
