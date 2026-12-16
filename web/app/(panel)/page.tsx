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
import { useI18n } from '@/components/panel/i18n-provider'
import type { ProcInfo, StatusResponse } from '@/lib/types'

type BotAction = 'start' | 'stop' | 'restart' | 'kill'

export default function DashboardPage() {
  const { t } = useI18n()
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
          <h1 className="text-xl font-semibold">{t('dashboard.title')}</h1>
          <p className="text-sm text-muted-foreground">{t('dashboard.subtitle')}</p>
        </div>
        <Button variant="outline" size="sm" onClick={() => void load()}>
          <RefreshCw className="size-4" /> {t('dashboard.refresh')}
        </Button>
      </div>

      {loadError ? <p className="text-sm text-destructive">{loadError}</p> : null}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>{t('dashboard.botStatus')}</CardDescription>
            <CardTitle className="flex items-center gap-2 text-base">
              <span
                className={`inline-block size-2.5 rounded-full ${running ? 'animate-pulse bg-emerald-400' : 'bg-destructive'}`}
              />
              {running ? t('dashboard.running') : t('dashboard.stopped')}
            </CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>{t('dashboard.panePid')}</CardDescription>
            <CardTitle className="text-base">{status?.panePid ?? '—'}</CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>{t('dashboard.uptime')}</CardDescription>
            <CardTitle className="text-base">{rootProcess?.etime ?? '—'}</CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>{t('dashboard.tmuxSession')}</CardDescription>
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
            <CardTitle className="text-base">{t('dashboard.processControl')}</CardTitle>
            <CardDescription>
              {running ? t('dashboard.processControlActive') : t('dashboard.processControlInactive')}
            </CardDescription>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" disabled={running || busy !== ''} onClick={() => void action('start')}>
              <Play className="size-4" /> {t('dashboard.start')}
            </Button>
            <Button size="sm" variant="secondary" disabled={busy !== ''} onClick={() => void action('restart')}>
              <RotateCcw className="size-4" /> {t('dashboard.restart')}
            </Button>
            <Button size="sm" variant="destructive" disabled={!running || busy !== ''} onClick={() => void action('stop')}>
              <Square className="size-4" /> {t('dashboard.stop')}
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
          <CardTitle className="text-base">{t('dashboard.botProcesses')}</CardTitle>
          <CardDescription>{t('dashboard.botProcessesDesc')}</CardDescription>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-20">{t('dashboard.pid')}</TableHead>
                <TableHead className="w-20">{t('dashboard.ppid')}</TableHead>
                <TableHead className="w-24">{t('dashboard.uptime')}</TableHead>
                <TableHead>{t('dashboard.command')}</TableHead>
                <TableHead className="w-16 text-right">{t('dashboard.action')}</TableHead>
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
                    {t('dashboard.noProcesses')}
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
            {t('dashboard.branch')} <Badge variant="secondary">{status?.git.branch ?? '—'}</Badge> ·{' '}
            {t('dashboard.changedFiles', { count: status?.git.changes.length ?? 0 })}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="max-h-40 overflow-y-auto rounded-md border bg-muted/30 p-2 font-mono text-xs">
            {status?.git.changes.length ? (
              status.git.changes.map((c) => <div key={c}>{c}</div>)
            ) : (
              <span className="text-muted-foreground">{t('dashboard.clean')}</span>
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
            <AlertDialogTitle>{t('dashboard.killTitle', { pid: killTarget?.pid ?? '' })}</AlertDialogTitle>
            <AlertDialogDescription>
              {t('dashboard.killDescription', { args: killTarget?.args ?? '' })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('dashboard.cancel')}</AlertDialogCancel>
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
