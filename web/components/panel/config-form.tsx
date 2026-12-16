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
import { useI18n } from '@/components/panel/i18n-provider'
import type { BotConfigValues } from '@/lib/types'

const LOG_LEVELS = ['silent', 'fatal', 'error', 'warn', 'info', 'debug', 'trace'] as const
const BROWSER_PLATFORMS = ['ubuntu', 'macOS', 'windows', 'baileys'] as const

const MESSAGE_FIELDS: { key: string; labelKey: string; hintKey?: string; long?: boolean }[] = [
  { key: 'ownerOnly', labelKey: 'msg.ownerOnly' },
  { key: 'groupOnly', labelKey: 'msg.groupOnly' },
  { key: 'privateOnly', labelKey: 'msg.privateOnly' },
  { key: 'adminOnly', labelKey: 'msg.adminOnly' },
  { key: 'botAdminOnly', labelKey: 'msg.botAdminOnly' },
  { key: 'cooldown', labelKey: 'msg.cooldown', hintKey: 'msg.cooldownHint', long: true },
  { key: 'limit', labelKey: 'msg.limit', hintKey: 'msg.limitHint', long: true },
  { key: 'error', labelKey: 'msg.error', long: true },
  { key: 'banned', labelKey: 'msg.banned' }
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
  const { t } = useI18n()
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
        setNotice(data.error ?? t('config.saveFailed'))
        setDetails(data.output ?? '')
      } else {
        setNotice(data.message ?? t('config.savedNotice'))
        await onSaved()
      }
    } catch (err) {
      setNotice((err as Error).message)
    } finally {
      setBusy('')
    }
  }

  async function restore() {
    if (!window.confirm(t('config.restoreConfirm'))) return
    setBusy('restore')
    setNotice('')
    setDetails('')
    try {
      await api('/api/config', { method: 'POST', body: JSON.stringify({ kind: 'config-restore' }) })
      setNotice(t('config.restored'))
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
          <CardTitle className="text-base">{t('config.title')}</CardTitle>
          <CardDescription>
            {t('config.desc')}
          </CardDescription>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {dirty ? (
            <Badge variant="secondary">{t('config.unsaved')}</Badge>
          ) : (
            <Badge variant="outline">{t('config.saved')}</Badge>
          )}
          <Button size="sm" variant="ghost" disabled={busy !== '' || !dirty} onClick={() => setV(initial)}>
            <Undo2 className="size-4" /> {t('config.reset')}
          </Button>
          <Button size="sm" variant="ghost" disabled={busy !== ''} onClick={() => void restore()}>
            <RotateCcw className={`size-4 ${busy === 'restore' ? 'animate-spin' : ''}`} /> {t('config.restore')}
          </Button>
          <Button size="sm" disabled={busy !== '' || !dirty || Boolean(configError)} onClick={() => void save()}>
            <Save className="size-4" /> {busy === 'save' ? t('editor.saving') : t('editor.save')}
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
          <Section title={t('config.sectionBot')} desc={t('config.sectionBotDesc')}>
            <Field label={t('config.botName')}>
              <Input value={v.bot.name} onChange={(e) => set('bot', { ...v.bot, name: e.target.value })} />
            </Field>
            <Field label={t('config.botNumber')} hint={t('config.botNumberHint')}>
              <Input value={v.bot.number} onChange={(e) => set('bot', { ...v.bot, number: e.target.value })} />
            </Field>
            <Field label={t('config.pairingType')}>
              <Select
                value={v.pairing.type}
                options={[
                  { value: 'qr', label: t('config.pairingQr') },
                  { value: 'code', label: t('config.pairingCode') }
                ]}
                onChange={(x) => set('pairing', { ...v.pairing, type: x as 'qr' | 'code' })}
              />
            </Field>
            <Field label={t('config.customCode')} hint={t('config.customCodeHint')}>
              <Input
                value={v.pairing.customCode}
                maxLength={8}
                disabled={v.pairing.type !== 'code'}
                placeholder={t('config.optional')}
                onChange={(e) => set('pairing', { ...v.pairing, customCode: e.target.value.toUpperCase() })}
              />
            </Field>
          </Section>

          <Section title={t('config.sectionBehavior')} desc={t('config.sectionBehaviorDesc')}>
            <Field label={t('config.botMode')}>
              <Select
                value={v.mode}
                options={[
                  { value: 'public', label: t('config.modePublic') },
                  { value: 'self', label: t('config.modeSelf') }
                ]}
                onChange={(x) => set('mode', x as 'public' | 'self')}
              />
            </Field>
            <Field label={t('config.prefixes')} hint={t('config.prefixesHint')}>
              <StringListInput value={v.prefixes} onChange={(p) => set('prefixes', p)} placeholder=". ! /" />
            </Field>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label={t('config.cooldown')}>
                <Input
                  type="number"
                  min={0}
                  value={v.cooldownMs}
                  onChange={(e) => set('cooldownMs', Number(e.target.value))}
                />
              </Field>
              <Field label={t('config.timezone')}>
                <Input value={v.timezone} onChange={(e) => set('timezone', e.target.value)} />
              </Field>
            </div>
          </Section>

          <Section title={t('config.sectionConnection')} desc={t('config.sectionConnectionDesc')}>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label={t('config.browserPlatform')}>
                <Select
                  value={v.browser.platform}
                  options={BROWSER_PLATFORMS.map((p) => ({ value: p, label: p }))}
                  onChange={(x) =>
                    set('browser', { ...v.browser, platform: x as BotConfigValues['browser']['platform'] })
                  }
                />
              </Field>
              <Field label={t('config.browserName')}>
                <Input value={v.browser.name} onChange={(e) => set('browser', { ...v.browser, name: e.target.value })} />
              </Field>
            </div>
            <Field label={t('config.waVersion')} hint={t('config.waVersionHint')}>
              <Input value={v.waVersion} onChange={(e) => set('waVersion', e.target.value)} placeholder={t('config.auto')} />
            </Field>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label={t('config.logLevel')}>
                <Select
                  value={v.logLevel}
                  options={LOG_LEVELS.map((l) => ({ value: l, label: l }))}
                  onChange={(x) => set('logLevel', x)}
                />
              </Field>
              <Field label={t('config.baileysLogLevel')}>
                <Select
                  value={v.baileysLogLevel}
                  options={LOG_LEVELS.map((l) => ({ value: l, label: l }))}
                  onChange={(x) => set('baileysLogLevel', x)}
                />
              </Field>
            </div>
          </Section>

          <Section title={t('config.sectionPaths')} desc={t('config.sectionPathsDesc')}>
            <Field label={t('config.database')}>
              <Input value={v.paths.database} onChange={(e) => set('paths', { ...v.paths, database: e.target.value })} />
            </Field>
            <Field label={t('config.auth')}>
              <Input value={v.paths.auth} onChange={(e) => set('paths', { ...v.paths, auth: e.target.value })} />
            </Field>
            <p className="text-xs text-muted-foreground">
              {t('config.pathsNote')}
            </p>
          </Section>

          <Section title={t('config.sectionOwner')} desc={t('config.sectionOwnerDesc')}>
            <div className="space-y-2">
              {v.owners.map((o, i) => (
                <div key={i} className="grid grid-cols-1 gap-2 sm:grid-cols-[10rem_1fr_auto] sm:items-center">
                  <Input
                    value={o.name}
                    placeholder={t('config.ownerName')}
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
                    title={t('config.removeOwner')}
                    className="justify-self-end sm:justify-self-auto"
                    onClick={() => set('owners', v.owners.filter((_, j) => j !== i))}
                  >
                    <Trash2 className="size-4" />
                  </Button>
                </div>
              ))}
              {!v.owners.length ? (
                <p className="text-xs text-muted-foreground">{t('config.noOwner')}</p>
              ) : null}
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => set('owners', [...v.owners, { name: '', number: '' }])}
              >
                <Plus className="size-4" /> {t('config.addOwner')}
              </Button>
            </div>
          </Section>

          <Section title={t('config.sectionToggle')} desc={t('config.sectionToggleDesc')}>
            <div className="grid gap-2 sm:grid-cols-2">
              <ToggleField
                label={t('config.autoRead')}
                hint={t('config.autoReadHint')}
                checked={v.autoRead}
                onChange={(x) => set('autoRead', x)}
              />
              <ToggleField
                label={t('config.alwaysOnline')}
                checked={v.alwaysOnline}
                onChange={(x) => set('alwaysOnline', x)}
              />
              <ToggleField
                label={t('config.notifyStart')}
                checked={v.notifyOwnerOnStart}
                onChange={(x) => set('notifyOwnerOnStart', x)}
              />
              <ToggleField label={t('config.hotReload')} checked={v.hotReload} onChange={(x) => set('hotReload', x)} />
              <ToggleField label={t('config.welcome')} checked={v.welcome} onChange={(x) => set('welcome', x)} />
              <ToggleField label={t('config.goodbye')} checked={v.goodbye} onChange={(x) => set('goodbye', x)} />
            </div>
          </Section>

          <Section title={t('config.sectionMessages')} desc={t('config.sectionMessagesDesc')}>
            <div className="grid gap-3 sm:grid-cols-2">
              {MESSAGE_FIELDS.map((m) => (
                <Field
                  key={m.key}
                  label={t(m.labelKey)}
                  hint={m.hintKey ? t(m.hintKey) : undefined}
                  className={m.long ? 'sm:col-span-2' : undefined}
                >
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
          {t('config.footer')}
        </p>
      </CardContent>
    </Card>
  )
}
