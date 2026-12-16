'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { Megaphone, RefreshCw, Send, TriangleAlert, Wrench } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Label } from '@/components/ui/label'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Textarea } from '@/components/ui/textarea'
import { TargetPicker } from '@/components/panel/target-picker'
import { api } from '@/lib/client'
import { useI18n } from '@/components/panel/i18n-provider'
import type { MessageTargets, OutboxEntry } from '@/lib/types'

interface MessageResponse {
  dbPath: string
  running: boolean
  entries: OutboxEntry[]
  targets: MessageTargets | null
}

const TEMPLATES = [
  {
    labelKey: 'message.templateAnnouncement',
    icon: Megaphone,
    text: '📢 *PENGUMUMAN*\n\n'
  },
  {
    labelKey: 'message.templateWarning',
    icon: TriangleAlert,
    text: '⚠️ *PERINGATAN*\n\n'
  },
  {
    labelKey: 'message.templateMaintenance',
    icon: Wrench,
    text: '🛠️ *MAINTENANCE*\n\nBot akan segera di-maintenance. Mohon bersabar.'
  }
]

function formatTime(ts: number, locale: string): string {
  return new Date(ts).toLocaleString(locale, { dateStyle: 'short', timeStyle: 'medium' })
}

function StatusBadge({ entry }: { entry: OutboxEntry }) {
  const { t } = useI18n()
  if (entry.status === 'sent') return <Badge variant="secondary">{t('message.sent')}</Badge>
  if (entry.status === 'failed')
    return (
      <Badge variant="destructive" title={entry.error ?? undefined}>
        {t('message.failed')}
      </Badge>
    )
  return <Badge variant="outline">{t('message.pending')}</Badge>
}

export default function MessagePage() {
  const { locale, t } = useI18n()
  const [target, setTarget] = useState('')
  const [text, setText] = useState('')
  const [data, setData] = useState<MessageResponse | null>(null)
  const [notice, setNotice] = useState('')
  const [sending, setSending] = useState(false)
  const [loading, setLoading] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const requested = useRef(false)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      setData(await api<MessageResponse>('/api/message?limit=50'))
    } catch (err) {
      setNotice((err as Error).message)
    } finally {
      setLoading(false)
    }
  }, [])

  const refreshTargets = useCallback(async () => {
    setRefreshing(true)
    setNotice('')
    try {
      await api('/api/message', { method: 'POST', body: JSON.stringify({ kind: 'refresh-targets' }) })
      setNotice(t('message.loadingTargetsNotice'))
      await load()
    } catch (err) {
      setNotice((err as Error).message)
    } finally {
      setRefreshing(false)
    }
  }, [load])

  useEffect(() => {
    void load()
    const timer = setInterval(() => void load(), 5000)
    return () => clearInterval(timer)
  }, [load])

  // saat pertama dibuka dan target belum pernah dimuat, minta bot mengirim daftarnya sekali
  useEffect(() => {
    if (!requested.current && data?.running && data.targets === null) {
      requested.current = true
      void refreshTargets()
    }
  }, [data, refreshTargets])

  async function send(e: React.FormEvent) {
    e.preventDefault()
    setSending(true)
    setNotice('')
    try {
      const res = await api<{ queued: number }>('/api/message', {
        method: 'POST',
        body: JSON.stringify({ target, text })
      })
      setNotice(t('message.queued', { count: res.queued }))
      setText('')
      await load()
    } catch (err) {
      setNotice((err as Error).message)
    } finally {
      setSending(false)
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold">{t('message.title')}</h1>
          <p className="text-sm text-muted-foreground">
            {t('message.subtitle')}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Badge variant={data?.running ? 'default' : 'destructive'}>
            {data?.running ? t('message.botRunning') : t('message.botStopped')}
          </Badge>
          <Button size="sm" variant="outline" disabled={loading} onClick={() => void load()}>
            <RefreshCw className={`size-4 ${loading ? 'animate-spin' : ''}`} /> {t('common.refresh')}
          </Button>
        </div>
      </div>

      {notice ? <p className="text-sm text-muted-foreground">{notice}</p> : null}

      {data && !data.running ? (
        <div className="rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm">
          {t('message.botOfflineNotice')}
        </div>
      ) : null}

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[1fr_1fr]">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">{t('message.writeTitle')}</CardTitle>
            <CardDescription>{t('message.writeDesc')}</CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={send} className="space-y-3">
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <Label htmlFor="target">{t('message.target')}</Label>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="h-6 px-2 text-xs"
                    disabled={refreshing || !data?.running}
                    onClick={() => void refreshTargets()}
                  >
                    <RefreshCw className={`size-3 ${refreshing ? 'animate-spin' : ''}`} /> {t('message.reloadTargets')}
                  </Button>
                </div>
                <TargetPicker
                  id="target"
                  targets={data?.targets ?? null}
                  value={target}
                  onChange={setTarget}
                  disabled={!data?.targets}
                  placeholder={data?.targets ? t('message.pickTarget') : t('message.targetsNotLoaded')}
                />
                {target ? (
                  <p className="truncate font-mono text-xs text-muted-foreground">{t('message.targetLabel', { target })}</p>
                ) : null}
                {data?.targets ? (
                  <p className="text-xs text-muted-foreground">
                    {t('message.targetsSummary', {
                      numbers: data.targets.numbers.length,
                      groups: data.targets.groups.length,
                      channels: data.targets.channels.length,
                      time: formatTime(data.targets.updatedAt, locale)
                    })}
                  </p>
                ) : (
                  <p className="text-xs text-muted-foreground">
                    {data?.running ? t('message.loadingTargets') : t('message.runBotForTargets')}
                  </p>
                )}
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="text">{t('message.message')}</Label>
                <Textarea
                  id="text"
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  placeholder={t('message.placeholder')}
                  rows={7}
                  maxLength={4000}
                  required
                />
                <p className="text-right text-xs text-muted-foreground">{text.length}/4000</p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {TEMPLATES.map(({ labelKey, icon: Icon, text: tpl }) => (
                  <Button
                    key={labelKey}
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => setText((v) => (v.trim() ? v : tpl))}
                  >
                    <Icon className="size-4" /> {t(labelKey)}
                  </Button>
                ))}
                <div className="flex-1" />
                <Button type="submit" className="w-full sm:w-auto" disabled={sending || !target.trim() || !text.trim()}>
                  <Send className="size-4" /> {sending ? t('message.sending') : t('message.send')}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>

        <Card className="min-h-[24rem]">
          <CardHeader>
            <CardTitle className="text-base">{t('message.historyTitle')}</CardTitle>
            <CardDescription>{t('message.historyDesc')}</CardDescription>
          </CardHeader>
          <CardContent className="max-h-[32rem] overflow-y-auto">
            {/* HP: daftar ringkas agar tidak perlu menggeser tabel */}
            <div className="space-y-2 sm:hidden">
              {data?.entries.length ? (
                data.entries.map((entry) => (
                  <div key={entry.id} className="rounded-md border p-2">
                    <div className="flex items-start justify-between gap-2">
                      <p className="min-w-0 flex-1 truncate font-mono text-xs" title={entry.target}>
                        {entry.target}
                      </p>
                      <StatusBadge entry={entry} />
                    </div>
                    <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">{entry.text}</p>
                    <p className="mt-1 text-[10px] text-muted-foreground">{formatTime(entry.ts, locale)}</p>
                  </div>
                ))
              ) : (
                <p className="py-6 text-center text-sm text-muted-foreground">{t('message.empty')}</p>
              )}
            </div>
            <div className="hidden sm:block">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-36">{t('common.time')}</TableHead>
                    <TableHead>{t('message.targetCol')}</TableHead>
                    <TableHead>{t('message.message')}</TableHead>
                    <TableHead className="w-20 text-right">{t('common.status')}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data?.entries.length ? (
                    data.entries.map((entry) => (
                      <TableRow key={entry.id}>
                        <TableCell className="font-mono text-xs">{formatTime(entry.ts, locale)}</TableCell>
                        <TableCell className="max-w-40 truncate font-mono text-xs" title={entry.target}>
                          {entry.target}
                        </TableCell>
                        <TableCell className="max-w-56 truncate text-xs" title={entry.text}>
                          {entry.text}
                        </TableCell>
                        <TableCell className="text-right">
                          <StatusBadge entry={entry} />
                        </TableCell>
                      </TableRow>
                    ))
                  ) : (
                    <TableRow>
                      <TableCell colSpan={4} className="text-center text-muted-foreground">
                        {t('message.empty')}
                      </TableCell>
                    </TableRow>
                  )}
                </TableBody>
              </Table>
            </div>
          </CardContent>
        </Card>
      </div>

      <p className="text-xs text-muted-foreground">
        {t('common.database')}: <span className="break-all font-mono">{data?.dbPath ?? '…'}</span>
      </p>
    </div>
  )
}
