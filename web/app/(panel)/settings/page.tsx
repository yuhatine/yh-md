'use client'

import { useCallback, useEffect, useState } from 'react'
import {
  Database,
  Download,
  KeyRound,
  RefreshCw,
  Server,
  SlidersHorizontal,
  Trash2,
  Upload,
  Wrench
} from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { ConfigForm } from '@/components/panel/config-form'
import { api } from '@/lib/client'
import { useI18n } from '@/components/panel/i18n-provider'
import type { AdvancedData, PanelDbInfo } from '@/lib/types'

const ENV_ROWS = [
  { name: 'YHMD_INITIAL_PASS', descKey: 'settings.envInitialPass' },
  { name: 'YHMD_USERNAME', descKey: 'settings.envUsername' },
  { name: 'YHMD_TMUX_SESSION', descKey: 'settings.envTmux' },
  { name: 'YHMD_PROJECT_ROOT', descKey: 'settings.envRoot' },
  { name: 'PORT', descKey: 'settings.envPort' }
]

function formatBytes(n: number): string {
  if (!n) return '0 B'
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`
  return `${(n / 1024 / 1024).toFixed(2)} MB`
}

export default function SettingsPage() {
  const { locale, t } = useI18n()
  const [username, setUsername] = useState('')
  const [role, setRole] = useState<'owner' | 'sub' | ''>('')
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [confirm, setConfirm] = useState('')
  const [notice, setNotice] = useState('')

  const [advanced, setAdvanced] = useState<AdvancedData | null>(null)
  const [output, setOutput] = useState('')
  const [busy, setBusy] = useState('')
  const [mode, setMode] = useState<'public' | 'self'>('public')
  const [limit, setLimit] = useState('')

  const [dbInfo, setDbInfo] = useState<PanelDbInfo | null>(null)
  const [dbBusy, setDbBusy] = useState('')
  const [dbNotice, setDbNotice] = useState('')
  const [importFile, setImportFile] = useState<File | null>(null)

  const loadAdvanced = useCallback(async () => {
    try {
      const data = await api<AdvancedData>('/api/config')
      setAdvanced(data)
      setMode(data.settings.find((s) => s.key === 'mode')?.value === 'self' ? 'self' : 'public')
      const l = data.settings.find((s) => s.key === 'limit:default')
      setLimit(l?.value ? String(l.value) : '')
    } catch (err) {
      setOutput((err as Error).message)
    }
  }, [])

  useEffect(() => {
    api<{ username: string; role?: 'owner' | 'sub' }>('/api/auth/me')
      .then((me) => {
        setUsername(me.username)
        if (me.role) setRole(me.role)
      })
      .catch(() => setNotice(t('settings.sessionInvalid')))
    void loadAdvanced()
  }, [loadAdvanced])

  const loadDbInfo = useCallback(async () => {
    setDbBusy('refresh')
    try {
      setDbInfo(await api<PanelDbInfo>('/api/panel-db'))
    } catch {
      // sub-user tanpa akses: abaikan
    } finally {
      setDbBusy('')
    }
  }, [])

  useEffect(() => {
    if (role === 'owner') void loadDbInfo()
  }, [role, loadDbInfo])

  async function importDb() {
    if (!importFile) return
    if (
      !window.confirm(t('settings.importConfirm', { name: importFile.name }))
    ) {
      return
    }
    setDbBusy('import')
    setDbNotice('')
    try {
      const fd = new FormData()
      fd.append('file', importFile)
      const res = await fetch('/api/panel-db', { method: 'POST', body: fd })
      const data = (await res.json()) as { message?: string; error?: string }
      if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`)
      setDbNotice(data.message ?? t('settings.dbImported'))
      setImportFile(null)
      setTimeout(() => {
        window.location.href = '/login'
      }, 1500)
    } catch (err) {
      setDbNotice((err as Error).message)
    } finally {
      setDbBusy('')
    }
  }

  async function changePassword(e: React.FormEvent) {
    e.preventDefault()
    if (next !== confirm) {
      setNotice(t('settings.passwordMismatch'))
      return
    }
    setBusy('password')
    setNotice('')
    try {
      await api('/api/auth/password', {
        method: 'POST',
        body: JSON.stringify({ current, next })
      })
      setNotice(t('settings.passwordChanged'))
      setCurrent('')
      setNext('')
      setConfirm('')
    } catch (err) {
      setNotice((err as Error).message)
    } finally {
      setBusy('')
    }
  }

  async function call(label: string, body: Record<string, unknown>) {
    setBusy(label)
    setOutput('')
    try {
      await api('/api/config', { method: 'POST', body: JSON.stringify(body) })
      const messages: Record<string, string> = {
        mode: t('settings.modeSaved'),
        limit: t('settings.limitSaved'),
        delete: t('settings.settingDeleted')
      }
      setOutput(messages[label] ?? t('settings.saved'))
      await loadAdvanced()
    } catch (err) {
      setOutput((err as Error).message)
    } finally {
      setBusy('')
    }
  }

  const settingsRows = advanced?.settings ?? []

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold">{t('settings.title')}</h1>
        <p className="text-sm text-muted-foreground">{t('settings.subtitle')}</p>
      </div>

      <Tabs defaultValue="akun">
        <TabsList>
          <TabsTrigger value="akun">{t('settings.tabAccount')}</TabsTrigger>
          <TabsTrigger value="advanced">
            <Wrench className="hidden size-3.5 sm:block" />
            <span className="sm:hidden">Advanced</span>
            <span className="hidden sm:inline">{t('settings.tabAdvanced')}</span>
          </TabsTrigger>
          {role === 'owner' ? (
            <TabsTrigger value="database">
              <Database className="hidden size-3.5 sm:block" /> {t('settings.tabDatabase')}
            </TabsTrigger>
          ) : null}
        </TabsList>

        <TabsContent value="akun" className="space-y-4">
          <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base">
                  <KeyRound className="size-4 text-muted-foreground" /> {t('settings.accountTitle')}
                </CardTitle>
                <CardDescription>
                  {t('settings.loggedInAs', {
                    user: `@${username || '…'}`,
                    role: role === 'owner' ? t('settings.roleOwner') : t('settings.roleSub')
                  })}
                </CardDescription>
              </CardHeader>
              <CardContent>
                <form onSubmit={changePassword} className="space-y-3">
                  <div className="space-y-1.5">
                    <Label htmlFor="current">{t('settings.currentPassword')}</Label>
                    <Input
                      id="current"
                      type="password"
                      autoComplete="current-password"
                      value={current}
                      onChange={(e) => setCurrent(e.target.value)}
                      required
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="next">{t('settings.newPassword')}</Label>
                    <Input
                      id="next"
                      type="password"
                      autoComplete="new-password"
                      value={next}
                      onChange={(e) => setNext(e.target.value)}
                      minLength={8}
                      required
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="confirm">{t('settings.confirmPassword')}</Label>
                    <Input
                      id="confirm"
                      type="password"
                      autoComplete="new-password"
                      value={confirm}
                      onChange={(e) => setConfirm(e.target.value)}
                      minLength={8}
                      required
                    />
                  </div>
                  {notice ? <p className="text-sm text-muted-foreground">{notice}</p> : null}
                  <Button type="submit" disabled={busy !== ''}>
                    {busy === 'password' ? t('settings.saving') : t('settings.changePassword')}
                  </Button>
                </form>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base">
                  <Server className="size-4 text-muted-foreground" /> {t('settings.runtimeTitle')}
                </CardTitle>
                <CardDescription>{t('settings.runtimeDesc')}</CardDescription>
              </CardHeader>
              <CardContent>
                <dl className="space-y-3">
                  {ENV_ROWS.map((row) => (
                    <div key={row.name} className="space-y-0.5">
                      <dt className="font-mono text-xs font-medium">{row.name}</dt>
                      <dd className="text-sm text-muted-foreground">{t(row.descKey)}</dd>
                    </div>
                  ))}
                </dl>
                <p className="mt-4 text-xs text-muted-foreground">
                  {t('settings.example')} <span className="font-mono">YHMD_INITIAL_PASS=rahasia npm run dev</span>
                </p>
              </CardContent>
            </Card>
          </div>
        </TabsContent>

        <TabsContent value="advanced" className="space-y-4">
          {advanced ? (
            <ConfigForm initial={advanced.values} configError={advanced.configError} onSaved={loadAdvanced} />
          ) : (
            <Card>
              <CardContent className="py-10 text-center text-sm text-muted-foreground">
                {t('settings.loadingConfig')}
              </CardContent>
            </Card>
          )}

          <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base">
                  <SlidersHorizontal className="size-4 text-muted-foreground" /> Runtime
                </CardTitle>
                <CardDescription>{t('settings.runtimeCardDesc')}</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="space-y-1.5">
                  <Label>{t('settings.botMode')}</Label>
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant={mode === 'self' ? 'default' : 'secondary'}>{mode}</Badge>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={busy !== '' || mode === 'public'}
                      onClick={() => {
                        setMode('public')
                        void call('mode', { kind: 'setting', key: 'mode', value: 'public' })
                      }}
                    >
                      Public
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={busy !== '' || mode === 'self'}
                      onClick={() => {
                        setMode('self')
                        void call('mode', { kind: 'setting', key: 'mode', value: 'self' })
                      }}
                    >
                      Self
                    </Button>
                  </div>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="adv-limit">{t('settings.limitLabel')}</Label>
                  <div className="flex flex-wrap items-center gap-2">
                    <Input
                      id="adv-limit"
                      type="number"
                      min={1}
                      className="w-24 sm:w-32"
                      value={limit}
                      onChange={(e) => setLimit(e.target.value)}
                    />
                    <Button
                      size="sm"
                      disabled={busy !== '' || !limit}
                      onClick={() => void call('limit', { kind: 'setting', key: 'limit:default', value: Number(limit) })}
                    >
                      {t('common.save')}
                    </Button>
                  </div>
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base">
                  <Database className="size-4 text-muted-foreground" /> {t('settings.infoTitle')}
                </CardTitle>
                <CardDescription>{t('settings.infoDesc')}</CardDescription>
              </CardHeader>
              <CardContent className="space-y-2 text-sm text-muted-foreground">
                <p>
                  {t('settings.botDatabase')} <span className="break-all font-mono text-foreground">{advanced?.dbPath ?? '…'}</span>
                </p>
                <p>
                  {t('settings.configPath')} <span className="font-mono text-foreground">~/yh-md/yhmd.config.ts</span>
                </p>
                <p>{t('settings.configNote')}</p>
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">{t('settings.savedSettings')}</CardTitle>
              <CardDescription>
                {t('settings.savedSettingsBefore')} <span className="font-mono">settings</span>{' '}
                {t('settings.savedSettingsAfter')}
              </CardDescription>
            </CardHeader>
            <CardContent className="max-h-[28rem] overflow-y-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t('settings.key')}</TableHead>
                    <TableHead className="w-24">{t('settings.type')}</TableHead>
                    <TableHead>{t('settings.value')}</TableHead>
                    <TableHead className="w-16 text-right">{t('users.actions')}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {settingsRows.length ? (
                    settingsRows.map((s) => (
                      <TableRow key={s.key}>
                        <TableCell className="font-mono text-xs">{s.key}</TableCell>
                        <TableCell>
                          <Badge variant="outline">{s.category}</Badge>
                        </TableCell>
                        <TableCell className="max-w-64 truncate text-xs" title={s.value ?? ''}>
                          {s.value ?? '—'}
                        </TableCell>
                        <TableCell className="text-right">
                          <Button
                            size="icon"
                            variant="ghost"
                            title={t('settings.deleteSetting')}
                            disabled={busy !== '' || s.key === 'mode' || s.key === 'limit:default'}
                            onClick={() => void call('delete', { kind: 'setting-delete', key: s.key })}
                          >
                            <Trash2 className="size-4" />
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))
                  ) : (
                    <TableRow>
                      <TableCell colSpan={4} className="text-center text-muted-foreground">
                        {t('settings.empty')}
                      </TableCell>
                    </TableRow>
                  )}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </TabsContent>

        {role === 'owner' ? (
          <TabsContent value="database" className="space-y-4">
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base">
                  <Database className="size-4 text-muted-foreground" /> {t('settings.panelDbTitle')}
                </CardTitle>
                <CardDescription>
                  {t('settings.panelDbDesc')}
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <dl className="grid gap-3 text-sm sm:grid-cols-2">
                  <div className="space-y-0.5">
                    <dt className="text-xs text-muted-foreground">{t('settings.fileLocation')}</dt>
                    <dd className="break-all font-mono text-xs">{dbInfo?.path ?? '…'}</dd>
                  </div>
                  <div className="space-y-0.5">
                    <dt className="text-xs text-muted-foreground">{t('settings.size')}</dt>
                    <dd className="font-mono text-xs">{dbInfo ? formatBytes(dbInfo.size) : '…'}</dd>
                  </div>
                  <div className="space-y-0.5">
                    <dt className="text-xs text-muted-foreground">{t('settings.owner')}</dt>
                    <dd className="font-mono text-xs">{dbInfo?.owner ? `@${dbInfo.owner}` : '…'}</dd>
                  </div>
                  <div className="space-y-0.5">
                    <dt className="text-xs text-muted-foreground">{t('settings.subusers')}</dt>
                    <dd className="font-mono text-xs">{dbInfo ? t('settings.subuserCount', { count: dbInfo.subusers }) : '…'}</dd>
                  </div>
                  <div className="space-y-0.5 sm:col-span-2">
                    <dt className="text-xs text-muted-foreground">{t('settings.lastModified')}</dt>
                    <dd className="font-mono text-xs">
                      {dbInfo?.mtime ? new Date(dbInfo.mtime).toLocaleString(locale) : '…'}
                    </dd>
                  </div>
                </dl>

                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      window.location.href = '/api/panel-db?download=1'
                    }}
                  >
                    <Download className="size-4" /> {t('settings.exportDb')}
                  </Button>
                  <Button variant="ghost" size="sm" disabled={dbBusy !== ''} onClick={() => void loadDbInfo()}>
                    <RefreshCw className={`size-4 ${dbBusy === 'refresh' ? 'animate-spin' : ''}`} /> {t('settings.reloadInfo')}
                  </Button>
                </div>

                <div className="space-y-2 rounded-md border p-3">
                  <Label htmlFor="db-import">{t('settings.importDb')}</Label>
                  <div className="flex flex-wrap items-center gap-2">
                    <Input
                      id="db-import"
                      type="file"
                      accept=".db,application/x-sqlite3,application/vnd.sqlite3"
                      className="max-w-full sm:max-w-72"
                      onChange={(e) => setImportFile(e.target.files?.[0] ?? null)}
                    />
                    <Button size="sm" disabled={!importFile || dbBusy !== ''} onClick={() => void importDb()}>
                      <Upload className="size-4" /> {dbBusy === 'import' ? t('settings.importing') : t('settings.import')}
                    </Button>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {t('settings.importNoteBefore')}{' '}
                    <span className="font-mono">panel.db.pre-import</span> {t('settings.importNoteAfter')}
                  </p>
                </div>

                {dbNotice ? <p className="text-sm text-muted-foreground">{dbNotice}</p> : null}
              </CardContent>
            </Card>
          </TabsContent>
        ) : null}
      </Tabs>
    </div>
  )
}
