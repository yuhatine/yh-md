'use client'

import { useCallback, useEffect, useState } from 'react'
import { GitBranch, Play, RefreshCw, RotateCcw, Skull, Square, TerminalSquare } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Separator } from '@/components/ui/separator'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle
} from '@/components/ui/alert-dialog'
import { api } from '@/lib/client'
import type { ProcInfo, StatusResponse } from '@/lib/types'

type BotAction = 'start' | 'stop' | 'restart' | 'kill'

export default function DashboardPage() {
  const [status, setStatus] = useState<StatusResponse | null>(null)
  const [loadError, setLoadError] = useState('')
  const [busy, setBusy] = useState('')
  const [notice, setNotice] = useState('')
  const [killTarget, setKillTarget] = useState<ProcInfo | null>(null)

  const load = useCallback(async () => {
    try {
      setStatus(await api<StatusResponse>('/api/status'))
      setLoadError('')
    } catch (err) {
      setLoadError((err as Error).message)
    }
  }, [])

  useEffect(() => {
    void load()
    const timer = setInterval(() => void load(), 5000)
    return () => clearInterval(timer)
  }, [load])

  async function action(name: BotAction, pid?: number) {
    setBusy(name)
    setNotice('')
    try {
      const res = await api<{ message: string }>(`/api/bot/${name}`, {
        method: 'POST',
        body: JSON.stringify(pid ? { pid } : {})
      })
      setNotice(res.message)
    } catch (err) {
      setNotice((err as Error).message)
    } finally {
      setBusy('')
      await load()
    }
  }

  const running = status?.running ?? false
  const rootProcess = status?.processes.find((p) => p.pid === status.panePid)

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold">Dashboard</h1>
          <p className="text-sm text-muted-foreground">Status dan kontrol proses bot.</p>
        </div>
        <Button variant="outline" size="sm" onClick={() => void load()}>
          <RefreshCw className="size-4" /> Refresh
        </Button>
      </div>

      {loadError ? <p className="text-sm text-destructive">{loadError}</p> : null}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Status bot</CardDescription>
            <CardTitle className="flex items-center gap-2 text-base">
              <span
                className={`inline-block size-2.5 rounded-full ${running ? 'animate-pulse bg-emerald-400' : 'bg-destructive'}`}
              />
              {running ? 'Berjalan' : 'Berhenti'}
            </CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>PID pane</CardDescription>
            <CardTitle className="text-base">{status?.panePid ?? '—'}</CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Uptime</CardDescription>
            <CardTitle className="text-base">{rootProcess?.etime ?? '—'}</CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Sesi tmux</CardDescription>
            <CardTitle className="flex items-center gap-2 text-base">
              <TerminalSquare className="size-4 text-muted-foreground" />
              {status?.session ?? 'yhmd'}
            </CardTitle>
          </CardHeader>
        </Card>
      </div>

      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 space-y-0">
          <div>
            <CardTitle className="text-base">Kontrol proses</CardTitle>
            <CardDescription>
              {running ? 'Bot aktif di tmux. Restart akan menghentikan lalu menjalankan ulang.' : 'Bot tidak berjalan.'}
            </CardDescription>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" disabled={running || busy !== ''} onClick={() => void action('start')}>
              <Play className="size-4" /> Start
            </Button>
            <Button size="sm" variant="secondary" disabled={busy !== ''} onClick={() => void action('restart')}>
              <RotateCcw className="size-4" /> Restart
            </Button>
            <Button size="sm" variant="destructive" disabled={!running || busy !== ''} onClick={() => void action('stop')}>
              <Square className="size-4" /> Stop
            </Button>
          </div>
        </CardHeader>
        {notice ? (
          <CardContent className="pt-0">
            <p className="text-sm text-muted-foreground">{notice}</p>
          </CardContent>
        ) : null}
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Proses bot</CardTitle>
          <CardDescription>Pohon proses turunan dari pane tmux. Kill = SIGKILL.</CardDescription>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-20">PID</TableHead>
                <TableHead className="w-20">PPID</TableHead>
                <TableHead className="w-24">Uptime</TableHead>
                <TableHead>Command</TableHead>
                <TableHead className="w-16 text-right">Aksi</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {status?.processes.length ? (
                status.processes.map((p) => (
                  <TableRow key={p.pid}>
                    <TableCell className="font-mono">{p.pid}</TableCell>
                    <TableCell className="font-mono">{p.ppid}</TableCell>
                    <TableCell className="font-mono">{p.etime}</TableCell>
                    <TableCell className="max-w-[28rem] truncate font-mono text-xs" title={p.args}>
                      {p.args}
                    </TableCell>
                    <TableCell className="text-right">
                      <Button
                        size="icon"
                        variant="ghost"
                        className="text-destructive hover:text-destructive"
                        disabled={busy !== ''}
                        onClick={() => setKillTarget(p)}
                      >
                        <Skull className="size-4" />
                      </Button>
                    </TableCell>
                  </TableRow>
                ))
              ) : (
                <TableRow>
                  <TableCell colSpan={5} className="text-center text-muted-foreground">
                    Tidak ada proses.
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <GitBranch className="size-4 text-muted-foreground" /> Git
          </CardTitle>
          <CardDescription>
            Branch <Badge variant="secondary">{status?.git.branch ?? '—'}</Badge> ·{' '}
            {status?.git.changes.length ?? 0} file berubah
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="max-h-40 overflow-y-auto rounded-md border bg-muted/30 p-2 font-mono text-xs">
            {status?.git.changes.length ? (
              status.git.changes.map((c) => <div key={c}>{c}</div>)
            ) : (
              <span className="text-muted-foreground">Bersih.</span>
            )}
          </div>
          <Separator />
          <div className="space-y-1 font-mono text-xs text-muted-foreground">
            {status?.git.log.map((l) => <div key={l}>{l}</div>)}
          </div>
        </CardContent>
      </Card>

      <AlertDialog open={killTarget !== null} onOpenChange={(open) => !open && setKillTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Kill PID {killTarget?.pid}?</AlertDialogTitle>
            <AlertDialogDescription>
              Proses <span className="font-mono">{killTarget?.args}</span> akan dihentikan paksa (SIGKILL).
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Batal</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-white hover:bg-destructive/90"
              onClick={() => {
                if (killTarget) void action('kill', killTarget.pid)
                setKillTarget(null)
              }}
            >
              Kill
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
