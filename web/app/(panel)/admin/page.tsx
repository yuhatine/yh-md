'use client'

import { useCallback, useEffect, useState } from 'react'
import {
  ArrowDown,
  ArrowUp,
  Ban,
  Crown,
  Plus,
  RefreshCw,
  ShieldCheck,
  UserCheck,
  UserMinus,
  Users
} from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { api } from '@/lib/client'
import { useI18n } from '@/components/panel/i18n-provider'
import type { AdminData, AdminJob } from '@/lib/types'

function formatTime(ts: number, locale: string): string {
  return new Date(ts).toLocaleString(locale, { dateStyle: 'short', timeStyle: 'medium' })
}

function JobBadge({ status }: { status: AdminJob['status'] }) {
  const { t } = useI18n()
  if (status === 'done') return <Badge variant="secondary">{t('admin.jobDone')}</Badge>
  if (status === 'failed') return <Badge variant="destructive">{t('admin.jobFailed')}</Badge>
  return <Badge variant="outline">{t('admin.jobPending')}</Badge>
}

export default function AdminPage() {
  const { locale, t } = useI18n()
  const [data, setData] = useState<AdminData | null>(null)
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState('')
  const [banTarget, setBanTarget] = useState('')
  const [limit, setLimit] = useState('')
  const [addUser, setAddUser] = useState('')
  const [selected, setSelected] = useState<string | null>(null)

  const load = useCallback(async () => {
    try {
      setData(await api<AdminData>('/api/admin'))
    } catch (err) {
      setNotice((err as Error).message)
    }
  }, [])

  useEffect(() => {
    void load()
    const timer = setInterval(() => void load(), 4000)
    return () => clearInterval(timer)
  }, [load])

  useEffect(() => {
    if (data && !limit) setLimit(String(data.defaultLimit))
  }, [data, limit])

  async function post(body: Record<string, unknown>, label: string) {
    setBusy(label)
    setNotice('')
    try {
      await api('/api/admin', { method: 'POST', body: JSON.stringify(body) })
      setNotice(t('admin.actionSent'))
      await load()
    } catch (err) {
      setNotice((err as Error).message)
    } finally {
      setBusy('')
    }
  }

  const info = data?.groupInfo && data.groupInfo.id === selected ? data.groupInfo : null
  const infoPending =
    selected !== null &&
    (data?.jobs.some(
      (j) => j.status === 'pending' && j.action === 'group_info' && j.params.group === selected
    ) ??
      false)

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-xl font-semibold">
            <ShieldCheck className="size-5 text-emerald-400" /> {t('admin.title')}
          </h1>
          <p className="text-sm text-muted-foreground">
            {t('admin.subtitle')}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Badge variant={data?.running ? 'default' : 'destructive'}>
            bot {data?.running ? t('dashboard.running') : t('dashboard.stopped')}
          </Badge>
          <Badge variant="outline">{t('admin.queue', { count: data?.pending ?? 0 })}</Badge>
          <Button size="sm" variant="outline" onClick={() => void load()}>
            <RefreshCw className="size-4" /> {t('common.refresh')}
          </Button>
        </div>
      </div>

      {notice ? <p className="text-sm text-muted-foreground">{notice}</p> : null}
      {data && !data.running ? (
        <div className="rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm">
          {t('admin.botOffline')}
        </div>
      ) : null}

      <Tabs defaultValue="grup">
        <TabsList>
          <TabsTrigger value="grup">{t('admin.tabGroups')}</TabsTrigger>
          <TabsTrigger value="pengguna">{t('admin.tabUsers')}</TabsTrigger>
          <TabsTrigger value="antrean">{t('admin.tabQueue')}</TabsTrigger>
        </TabsList>

        <TabsContent value="grup" className="space-y-4">
          <Card>
            <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 space-y-0">
              <div>
                <CardTitle className="flex items-center gap-2 text-base">
                  <Users className="size-4 text-muted-foreground" /> {t('admin.groupList')}
                </CardTitle>
                <CardDescription>{t('admin.groupListDesc')}</CardDescription>
              </div>
              <Button
                size="sm"
                variant="outline"
                disabled={busy !== ''}
                onClick={() => void post({ kind: 'job', action: 'list_groups' }, 'list')}
              >
                <RefreshCw className="size-4" /> {t('admin.loadGroups')}
              </Button>
            </CardHeader>
            <CardContent>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t('admin.name')}</TableHead>
                    <TableHead>{t('admin.id')}</TableHead>
                    <TableHead className="w-20 text-right">{t('admin.members')}</TableHead>
                    <TableHead className="w-28 text-right">{t('admin.action')}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data?.groups?.length ? (
                    data.groups.map((g) => (
                      <TableRow key={g.id}>
                        <TableCell className="max-w-56 truncate">{g.subject}</TableCell>
                        <TableCell className="font-mono text-xs">{g.id}</TableCell>
                        <TableCell className="text-right">{g.size}</TableCell>
                        <TableCell className="text-right">
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={busy !== ''}
                            onClick={() => {
                              setSelected(g.id)
                              void post({ kind: 'job', action: 'group_info', group: g.id }, `info-${g.id}`)
                            }}
                          >
                            {t('admin.members')}
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))
                  ) : (
                    <TableRow>
                      <TableCell colSpan={4} className="text-center text-muted-foreground">
                        {t('admin.noGroups')}
                      </TableCell>
                    </TableRow>
                  )}
                </TableBody>
              </Table>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">
                {t('admin.groupMembers')}{' '}
                {info ? <span className="text-muted-foreground">· {info.subject}</span> : null}
              </CardTitle>
              <CardDescription>
                {selected
                  ? t('admin.groupLabel', { id: selected })
                  : t('admin.pickGroup')}
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {selected ? (
                <div className="flex flex-wrap items-center gap-2">
                  <Input
                    className="max-w-sm"
                    placeholder={t('admin.addMemberPlaceholder')}
                    value={addUser}
                    onChange={(e) => setAddUser(e.target.value)}
                  />
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={busy !== '' || !addUser.trim()}
                    onClick={() => {
                      const user = addUser.includes('@') ? addUser.trim() : `${addUser.replace(/\D/g, '')}@s.whatsapp.net`
                      void post({ kind: 'job', action: 'add', group: selected, user }, `add-${user}`)
                      setAddUser('')
                    }}
                  >
                    <Plus className="size-4" /> {t('admin.add')}
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={busy !== ''}
                    onClick={() => void post({ kind: 'job', action: 'group_info', group: selected }, `info-${selected}`)}
                  >
                    <RefreshCw className="size-4" /> {t('admin.refreshMembers')}
                  </Button>
                </div>
              ) : null}

              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t('admin.member')}</TableHead>
                    <TableHead className="w-28">{t('admin.role')}</TableHead>
                    <TableHead className="w-36 text-right">{t('admin.action')}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {info?.participants.length ? (
                    info.participants.map((p) => (
                      <TableRow key={p.id}>
                        <TableCell className="font-mono text-xs">{p.id}</TableCell>
                        <TableCell>
                          {p.admin ? (
                            <Badge>
                              <Crown className="size-3" /> {p.admin}
                            </Badge>
                          ) : (
                            <Badge variant="outline">{t('admin.memberRole')}</Badge>
                          )}
                        </TableCell>
                        <TableCell className="text-right">
                          <Button
                            size="icon"
                            variant="ghost"
                            title={t('admin.kick')}
                            disabled={busy !== ''}
                            onClick={() =>
                              void post(
                                { kind: 'job', action: 'kick', group: selected, user: p.id },
                                `kick-${p.id}`
                              )
                            }
                          >
                            <UserMinus className="size-4" />
                          </Button>
                          <Button
                            size="icon"
                            variant="ghost"
                            title={t('admin.makeAdmin')}
                            disabled={busy !== ''}
                            onClick={() =>
                              void post(
                                { kind: 'job', action: 'promote', group: selected, user: p.id },
                                `promote-${p.id}`
                              )
                            }
                          >
                            <ArrowUp className="size-4" />
                          </Button>
                          <Button
                            size="icon"
                            variant="ghost"
                            title={t('admin.revokeAdmin')}
                            disabled={busy !== ''}
                            onClick={() =>
                              void post(
                                { kind: 'job', action: 'demote', group: selected, user: p.id },
                                `demote-${p.id}`
                              )
                            }
                          >
                            <ArrowDown className="size-4" />
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))
                  ) : (
                    <TableRow>
                      <TableCell colSpan={3} className="text-center text-muted-foreground">
                        {infoPending ? t('admin.loadingMembers') : t('admin.noMembers')}
                      </TableCell>
                    </TableRow>
                  )}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="pengguna" className="space-y-4">
          <div className="grid gap-4 xl:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle className="text-base">{t('admin.botMode')}</CardTitle>
                <CardDescription>
                  {t('admin.botModeDesc')}
                </CardDescription>
              </CardHeader>
              <CardContent className="flex items-center gap-2">
                <Badge variant={data?.mode === 'self' ? 'default' : 'secondary'}>
                  {data?.mode === 'self' ? 'self' : 'public'}
                </Badge>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busy !== '' || data?.mode === 'public'}
                  onClick={() => void post({ kind: 'mode', value: 'public' }, 'mode-public')}
                >
                  Public
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busy !== '' || data?.mode === 'self'}
                  onClick={() => void post({ kind: 'mode', value: 'self' }, 'mode-self')}
                >
                  Self
                </Button>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-base">{t('admin.defaultLimit')}</CardTitle>
                <CardDescription>{t('admin.defaultLimitDesc')}</CardDescription>
              </CardHeader>
              <CardContent className="flex items-center gap-2">
                <Input
                  type="number"
                  min={1}
                  className="w-32"
                  value={limit}
                  onChange={(e) => setLimit(e.target.value)}
                />
                <Button
                  size="sm"
                  disabled={busy !== '' || !limit}
                  onClick={() => void post({ kind: 'limit', value: Number(limit) }, 'limit')}
                >
                  {t('common.save')}
                </Button>
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <Ban className="size-4 text-muted-foreground" /> {t('admin.banUser')}
              </CardTitle>
              <CardDescription>{t('admin.banDesc')}</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="flex flex-wrap items-center gap-2">
                <Input
                  className="max-w-sm"
                  placeholder={t('admin.banPlaceholder')}
                  value={banTarget}
                  onChange={(e) => setBanTarget(e.target.value)}
                />
                <Button
                  size="sm"
                  variant="destructive"
                  disabled={busy !== '' || !banTarget.trim()}
                  onClick={() => {
                    void post({ kind: 'ban', target: banTarget }, 'ban')
                    setBanTarget('')
                  }}
                >
                  <Ban className="size-4" /> {t('admin.ban')}
                </Button>
              </div>

              <div className="space-y-1">
                {data?.banned.length ? (
                  data.banned.map((jid) => (
                    <div key={jid} className="flex items-center gap-2 rounded border px-2 py-1.5">
                      <span className="flex-1 truncate font-mono text-xs">{jid}</span>
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={busy !== ''}
                        onClick={() => void post({ kind: 'ban', target: jid, undo: true }, `unban-${jid}`)}
                      >
                        <UserCheck className="size-4" /> {t('admin.unban')}
                      </Button>
                    </div>
                  ))
                ) : (
                  <p className="text-sm text-muted-foreground">{t('admin.noBanned')}</p>
                )}
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="antrean">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">{t('admin.queueTitle')}</CardTitle>
              <CardDescription>
                {t('admin.queueDesc')}
              </CardDescription>
            </CardHeader>
            <CardContent className="max-h-[60vh] overflow-y-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-36">{t('common.time')}</TableHead>
                    <TableHead className="w-24">{t('admin.action')}</TableHead>
                    <TableHead>{t('admin.target')}</TableHead>
                    <TableHead className="w-24 text-right">{t('common.status')}</TableHead>
                    <TableHead>{t('admin.result')}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data?.jobs.length ? (
                    data.jobs.map((job) => (
                      <TableRow key={job.id}>
                        <TableCell className="font-mono text-xs">{formatTime(job.ts, locale)}</TableCell>
                        <TableCell className="font-mono text-xs">{job.action}</TableCell>
                        <TableCell className="max-w-52 truncate font-mono text-xs" title={job.params.group}>
                          {job.params.group ?? '—'}
                          {job.params.user ? ` · ${job.params.user}` : ''}
                        </TableCell>
                        <TableCell className="text-right">
                          <JobBadge status={job.status} />
                        </TableCell>
                        <TableCell className="max-w-64 truncate text-xs" title={job.error ?? job.result ?? ''}>
                          {job.error ?? job.result ?? (job.status === 'pending' ? t('admin.pendingBot') : '')}
                        </TableCell>
                      </TableRow>
                    ))
                  ) : (
                    <TableRow>
                      <TableCell colSpan={5} className="text-center text-muted-foreground">
                        {t('admin.noJobs')}
                      </TableCell>
                    </TableRow>
                  )}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      <p className="text-xs text-muted-foreground">
        {t('common.database')}: <span className="font-mono">{data?.dbPath ?? '…'}</span>
      </p>
    </div>
  )
}
