'use client'

import { useCallback, useEffect, useState } from 'react'
import { Pause, Play, RefreshCw, Search, Zap } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { api } from '@/lib/client'
import type { LogsData } from '@/lib/types'

const nf = new Intl.NumberFormat('id-ID')

function shortJid(jid: string): string {
  return jid.split('@')[0] ?? jid
}

function formatTime(ts: number): string {
  return new Date(ts).toLocaleString('id-ID', { dateStyle: 'short', timeStyle: 'medium' })
}

function formatMs(ms: number): string {
  return ms >= 1000 ? `${(ms / 1000).toFixed(1)} s` : `${ms} ms`
}

export default function LogsPage() {
  const [data, setData] = useState<LogsData | null>(null)
  const [q, setQ] = useState('')
  const [live, setLive] = useState(true)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  const load = useCallback(async (query: string) => {
    setLoading(true)
    try {
      setData(await api<LogsData>(`/api/logs?limit=200&q=${encodeURIComponent(query)}`))
      setError('')
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    const debounce = setTimeout(() => void load(q), 300)
    if (!live) return () => clearTimeout(debounce)
    const timer = setInterval(() => void load(q), 4000)
    return () => {
      clearTimeout(debounce)
      clearInterval(timer)
    }
  }, [load, live, q])

  const maxCommand = data?.topCommands[0]?.count ?? 0
  const maxPlugin = data?.topPlugins[0]?.count ?? 0

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold">Log Command</h1>
          <p className="text-sm text-muted-foreground">
            Riwayat pemakaian command/plugin bot, dibaca langsung dari database bot.
          </p>
        </div>
        <div className="flex gap-2">
          <Button size="sm" variant={live ? 'default' : 'outline'} onClick={() => setLive((v) => !v)}>
            {live ? <Pause className="size-4" /> : <Play className="size-4" />}
            {live ? 'Live' : 'Paused'}
          </Button>
          <Button size="sm" variant="outline" disabled={loading} onClick={() => void load(q)}>
            <RefreshCw className={`size-4 ${loading ? 'animate-spin' : ''}`} /> Refresh
          </Button>
        </div>
      </div>

      {error ? <p className="text-sm text-destructive">{error}</p> : null}

      {data && !data.hasLog ? (
        <div className="rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm">
          Tabel <span className="font-mono">command_log</span> belum ada di database bot. Restart bot sekali
          agar log penggunaan mulai terekam (statistik historis di bawah tetap dari data lama).
        </div>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Terekam (log)</CardDescription>
            <CardTitle className="text-2xl">{nf.format(data?.totalLogged ?? 0)}</CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Hari ini</CardDescription>
            <CardTitle className="text-2xl">{nf.format(data?.today ?? 0)}</CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Total command (all-time)</CardDescription>
            <CardTitle className="text-2xl">{nf.format(data?.allTime.commands ?? 0)}</CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>User terdaftar</CardDescription>
            <CardTitle className="text-2xl">{nf.format(data?.allTime.users ?? 0)}</CardTitle>
          </CardHeader>
        </Card>
      </div>

      <div className="grid gap-4 xl:grid-cols-2">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-base">
              <Zap className="size-4 text-muted-foreground" /> Command terpopuler
            </CardTitle>
            <CardDescription>Dari log yang terekam.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2">
            {data?.topCommands.length ? (
              data.topCommands.map((t) => (
                <div key={t.command} className="space-y-1">
                  <div className="flex justify-between text-sm">
                    <span className="font-mono">.{t.command}</span>
                    <span className="text-muted-foreground">{nf.format(t.count)}</span>
                  </div>
                  <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                    <div
                      className="h-full rounded-full bg-emerald-400"
                      style={{ width: `${maxCommand ? Math.max(4, (t.count / maxCommand) * 100) : 0}%` }}
                    />
                  </div>
                </div>
              ))
            ) : (
              <p className="text-sm text-muted-foreground">Belum ada data.</p>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base">Plugin terpopuler</CardTitle>
            <CardDescription>Berdasarkan file plugin.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2">
            {data?.topPlugins.length ? (
              data.topPlugins.map((t) => (
                <div key={t.plugin} className="space-y-1">
                  <div className="flex justify-between text-sm">
                    <span className="font-mono">{t.plugin}</span>
                    <span className="text-muted-foreground">{nf.format(t.count)}</span>
                  </div>
                  <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                    <div
                      className="h-full rounded-full bg-sky-400"
                      style={{ width: `${maxPlugin ? Math.max(4, (t.count / maxPlugin) * 100) : 0}%` }}
                    />
                  </div>
                </div>
              ))
            ) : (
              <p className="text-sm text-muted-foreground">Belum ada data.</p>
            )}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 space-y-0">
          <CardTitle className="text-base">Riwayat terbaru</CardTitle>
          <div className="relative w-full sm:w-72">
            <Search className="absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              className="pl-8"
              placeholder="Filter command / plugin / user…"
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
          </div>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-40">Waktu</TableHead>
                <TableHead className="w-32">Command</TableHead>
                <TableHead className="w-28">Plugin</TableHead>
                <TableHead>User</TableHead>
                <TableHead className="w-24">Chat</TableHead>
                <TableHead className="w-20 text-right">Durasi</TableHead>
                <TableHead className="w-20 text-right">Status</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data?.entries.length ? (
                data.entries.map((e) => (
                  <TableRow key={e.id}>
                    <TableCell className="font-mono text-xs">{formatTime(e.ts)}</TableCell>
                    <TableCell className="font-mono text-xs">.{e.command}</TableCell>
                    <TableCell className="font-mono text-xs">{e.plugin}</TableCell>
                    <TableCell className="font-mono text-xs" title={e.user}>
                      {shortJid(e.user)}
                    </TableCell>
                    <TableCell>
                      <Badge variant="outline">{e.isGroup ? 'grup' : 'pribadi'}</Badge>
                    </TableCell>
                    <TableCell className="text-right font-mono text-xs">{formatMs(e.ms)}</TableCell>
                    <TableCell className="text-right">
                      <Badge variant={e.ok ? 'secondary' : 'destructive'}>{e.ok ? 'ok' : 'gagal'}</Badge>
                    </TableCell>
                  </TableRow>
                ))
              ) : (
                <TableRow>
                  <TableCell colSpan={7} className="text-center text-muted-foreground">
                    {data?.hasLog ? 'Tidak ada log yang cocok.' : 'Log belum tersedia.'}
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <p className="text-xs text-muted-foreground">
        Database: <span className="font-mono">{data?.dbPath ?? '…'}</span> (read-only)
      </p>
    </div>
  )
}
