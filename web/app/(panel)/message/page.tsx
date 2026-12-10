'use client'

import { useCallback, useEffect, useState } from 'react'
import { Megaphone, RefreshCw, Send, TriangleAlert, Wrench } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Textarea } from '@/components/ui/textarea'
import { api } from '@/lib/client'
import type { OutboxEntry } from '@/lib/types'

interface MessageResponse {
  dbPath: string
  running: boolean
  entries: OutboxEntry[]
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

  useEffect(() => {
    void load()
    const timer = setInterval(() => void load(), 5000)
    return () => clearInterval(timer)
  }, [load])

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

      <div className="grid gap-4 xl:grid-cols-[1fr_1fr]">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Tulis pesan</CardTitle>
            <CardDescription>Target bisa nomor telepon atau JID, lebih dari satu dipisah koma/spasi/baris baru.</CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={send} className="space-y-3">
              <div className="space-y-1.5">
                <Label htmlFor="target">Target</Label>
                <Input
                  id="target"
                  value={target}
                  onChange={(e) => setTarget(e.target.value)}
                  placeholder="6281234567890 atau 1203630xxxx@g.us"
                  required
                />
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
                <Button type="submit" disabled={sending || !target.trim() || !text.trim()}>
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
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-36">Waktu</TableHead>
                  <TableHead>Target</TableHead>
                  <TableHead>Pesan</TableHead>
                  <TableHead className="w-24 text-right">Status</TableHead>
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
          </CardContent>
        </Card>
      </div>

      <p className="text-xs text-muted-foreground">
        Database: <span className="font-mono">{data?.dbPath ?? '…'}</span>
      </p>
    </div>
  )
}
