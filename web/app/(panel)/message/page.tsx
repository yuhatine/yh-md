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
import type { MessageTargets, OutboxEntry } from '@/lib/types'

interface MessageResponse {
  dbPath: string
  running: boolean
  entries: OutboxEntry[]
  targets: MessageTargets | null
}

const TEMPLATES = [
  {
    label: 'Pengumuman',
    icon: Megaphone,
    text: '📢 *PENGUMUMAN*\n\n'
  },
  {
    label: 'Peringatan',
    icon: TriangleAlert,
    text: '⚠️ *PERINGATAN*\n\n'
  },
  {
    label: 'Maintenance',
    icon: Wrench,
    text: '🛠️ *MAINTENANCE*\n\nBot akan segera di-maintenance. Mohon bersabar.'
  }
]

function formatTime(ts: number): string {
  return new Date(ts).toLocaleString('id-ID', { dateStyle: 'short', timeStyle: 'medium' })
}

function StatusBadge({ entry }: { entry: OutboxEntry }) {
  if (entry.status === 'sent') return <Badge variant="secondary">terkirim</Badge>
  if (entry.status === 'failed')
    return (
      <Badge variant="destructive" title={entry.error ?? undefined}>
        gagal
      </Badge>
    )
  return <Badge variant="outline">menunggu</Badge>
}

export default function MessagePage() {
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
      setNotice('Memuat daftar target dari akun bot…')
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
      setNotice(`${res.queued} pesan masuk antrean.`)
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
          <h1 className="text-xl font-semibold">Kirim Pesan</h1>
          <p className="text-sm text-muted-foreground">
            Kirim pengumuman, peringatan, atau pesan apa pun sebagai bot.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Badge variant={data?.running ? 'default' : 'destructive'}>
            bot {data?.running ? 'berjalan' : 'berhenti'}
          </Badge>
          <Button size="sm" variant="outline" disabled={loading} onClick={() => void load()}>
            <RefreshCw className={`size-4 ${loading ? 'animate-spin' : ''}`} /> Refresh
          </Button>
        </div>
      </div>

      {notice ? <p className="text-sm text-muted-foreground">{notice}</p> : null}

      {data && !data.running ? (
        <div className="rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm">
          Bot sedang tidak berjalan. Pesan tetap masuk antrean dan akan dikirim setelah bot aktif.
        </div>
      ) : null}

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[1fr_1fr]">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Tulis pesan</CardTitle>
            <CardDescription>Pilih target dari nomor, grup, dan channel yang ada di akun WhatsApp bot.</CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={send} className="space-y-3">
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <Label htmlFor="target">Target</Label>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="h-6 px-2 text-xs"
                    disabled={refreshing || !data?.running}
                    onClick={() => void refreshTargets()}
                  >
                    <RefreshCw className={`size-3 ${refreshing ? 'animate-spin' : ''}`} /> Muat ulang
                  </Button>
                </div>
                <TargetPicker
                  id="target"
                  targets={data?.targets ?? null}
                  value={target}
                  onChange={setTarget}
                  disabled={!data?.targets}
                  placeholder={data?.targets ? 'Pilih target…' : 'Daftar target belum dimuat'}
                />
                {target ? (
                  <p className="truncate font-mono text-xs text-muted-foreground">target: {target}</p>
                ) : null}
                {data?.targets ? (
                  <p className="text-xs text-muted-foreground">
                    {data.targets.numbers.length} nomor · {data.targets.groups.length} grup · {data.targets.channels.length} channel
                    {' · '}
                    diperbarui {formatTime(data.targets.updatedAt)}
                  </p>
                ) : (
                  <p className="text-xs text-muted-foreground">
                    {data?.running ? 'Memuat daftar target dari bot…' : 'Jalankan bot untuk memuat daftar target.'}
                  </p>
                )}
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="text">Pesan</Label>
                <Textarea
                  id="text"
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  placeholder="Isi pesan… (format WhatsApp: *bold*, _italic_, ```mono```)"
                  rows={7}
                  maxLength={4000}
                  required
                />
                <p className="text-right text-xs text-muted-foreground">{text.length}/4000</p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {TEMPLATES.map(({ label, icon: Icon, text: tpl }) => (
                  <Button
                    key={label}
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => setText((v) => (v.trim() ? v : tpl))}
                  >
                    <Icon className="size-4" /> {label}
                  </Button>
                ))}
                <div className="flex-1" />
                <Button type="submit" className="w-full sm:w-auto" disabled={sending || !target.trim() || !text.trim()}>
                  <Send className="size-4" /> {sending ? 'Mengirim…' : 'Kirim'}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>

        <Card className="min-h-[24rem]">
          <CardHeader>
            <CardTitle className="text-base">Riwayat pesan</CardTitle>
            <CardDescription>Antrean dan status pengiriman oleh bot.</CardDescription>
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
                    <p className="mt-1 text-[10px] text-muted-foreground">{formatTime(entry.ts)}</p>
                  </div>
                ))
              ) : (
                <p className="py-6 text-center text-sm text-muted-foreground">Belum ada pesan.</p>
              )}
            </div>
            <div className="hidden sm:block">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-36">Waktu</TableHead>
                    <TableHead>Target</TableHead>
                    <TableHead>Pesan</TableHead>
                    <TableHead className="w-20 text-right">Status</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data?.entries.length ? (
                    data.entries.map((entry) => (
                      <TableRow key={entry.id}>
                        <TableCell className="font-mono text-xs">{formatTime(entry.ts)}</TableCell>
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
                        Belum ada pesan.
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
        Database: <span className="break-all font-mono">{data?.dbPath ?? '…'}</span>
      </p>
    </div>
  )
}
