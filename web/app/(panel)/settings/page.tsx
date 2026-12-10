'use client'

import dynamic from 'next/dynamic'
import { useCallback, useEffect, useState } from 'react'
import {
  Database,
  Download,
  KeyRound,
  RefreshCw,
  RotateCcw,
  Save,
  Server,
  ShieldCheck,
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
import { api } from '@/lib/client'
import { languageFromPath } from '@/lib/language'
import type { AdvancedData, PanelDbInfo } from '@/lib/types'

const CodeEditor = dynamic(() => import('@/components/panel/code-editor').then((m) => m.CodeEditor), {
  ssr: false,
  loading: () => (
    <div className="flex h-full items-center justify-center text-sm text-muted-foreground">Memuat editor…</div>
  )
})

const ENV_ROWS = [
  { name: 'YHMD_INITIAL_PASS', desc: 'Password awal saat panel pertama kali dijalankan (default 123456).' },
  { name: 'YHMD_USERNAME', desc: 'Username login owner (default yh-md).' },
  { name: 'YHMD_TMUX_SESSION', desc: 'Nama sesi tmux bot (default yhmd).' },
  { name: 'YHMD_PROJECT_ROOT', desc: 'Root proyek bot (default folder induk web/).' },
  { name: 'PORT', desc: 'Port panel (default 7710).' }
]

function formatBytes(n: number): string {
  if (!n) return '0 B'
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`
  return `${(n / 1024 / 1024).toFixed(2)} MB`
}

export default function SettingsPage() {
  const [username, setUsername] = useState('')
  const [role, setRole] = useState<'owner' | 'sub' | ''>('')
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [confirm, setConfirm] = useState('')
  const [notice, setNotice] = useState('')

  const [advanced, setAdvanced] = useState<AdvancedData | null>(null)
  const [configText, setConfigText] = useState('')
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
      setConfigText(data.config)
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
      .catch(() => setNotice('Sesi tidak valid, silakan login ulang.'))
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
      !window.confirm(
        `Impor ${importFile.name}? Seluruh akun, password, sub-user, dan sesi panel akan diganti dengan isi file ini.`
      )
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
      setDbNotice(data.message ?? 'Database diimpor.')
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
      setNotice('Konfirmasi password tidak cocok.')
      return
    }
    setBusy('password')
    setNotice('')
    try {
      await api('/api/auth/password', {
        method: 'POST',
        body: JSON.stringify({ current, next })
      })
      setNotice('Password berhasil diubah.')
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
        restore: 'Config dipulihkan dari backup. Restart bot agar berlaku.',
        mode: 'Mode bot tersimpan (berlaku langsung).',
        limit: 'Limit default tersimpan (berlaku langsung).',
        delete: 'Setting dihapus.'
      }
      setOutput(messages[label] ?? 'Tersimpan.')
      await loadAdvanced()
    } catch (err) {
      setOutput((err as Error).message)
    } finally {
      setBusy('')
    }
  }

  async function postConfig(kind: 'config-check' | 'config-save') {
    setBusy(kind === 'config-check' ? 'check' : 'save')
    setOutput('')
    try {
      const res = await fetch('/api/config', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ kind, content: configText })
      })
      const data = (await res.json()) as { ok?: boolean; output?: string; message?: string; error?: string }
      setOutput(data.ok ? (data.message ?? data.output ?? 'OK') : (data.output ?? data.error ?? `HTTP ${res.status}`))
      if (data.ok && kind === 'config-save') await loadAdvanced()
    } catch (err) {
      setOutput((err as Error).message)
    } finally {
      setBusy('')
    }
  }

  const settingsRows = advanced?.settings ?? []
  const configDirty = advanced !== null && configText !== advanced.config

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold">Pengaturan</h1>
        <p className="text-sm text-muted-foreground">Akun panel dan pengaturan penuh bot.</p>
      </div>

      <Tabs defaultValue="akun">
        <TabsList>
          <TabsTrigger value="akun">Akun</TabsTrigger>
          <TabsTrigger value="advanced">
            <Wrench className="mr-1 size-3.5" /> Advanced Settings
          </TabsTrigger>
          {role === 'owner' ? (
            <TabsTrigger value="database">
              <Database className="mr-1 size-3.5" /> Database
            </TabsTrigger>
          ) : null}
        </TabsList>

        <TabsContent value="akun" className="space-y-4">
          <div className="grid gap-4 xl:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base">
                  <KeyRound className="size-4 text-muted-foreground" /> Akun
                </CardTitle>
                <CardDescription>
                  Login sebagai <span className="font-medium text-foreground">@{username || '…'}</span>
                  {role ? ` · ${role === 'owner' ? 'owner' : 'sub-user'}` : ''}
                </CardDescription>
              </CardHeader>
              <CardContent>
                <form onSubmit={changePassword} className="space-y-3">
                  <div className="space-y-1.5">
                    <Label htmlFor="current">Password lama</Label>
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
                    <Label htmlFor="next">Password baru</Label>
                    <Input
                      id="next"
                      type="password"
                      autoComplete="new-password"
                      value={next}
                      onChange={(e) => setNext(e.target.value)}
                      minLength={4}
                      required
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="confirm">Konfirmasi password baru</Label>
                    <Input
                      id="confirm"
                      type="password"
                      autoComplete="new-password"
                      value={confirm}
                      onChange={(e) => setConfirm(e.target.value)}
                      minLength={4}
                      required
                    />
                  </div>
                  {notice ? <p className="text-sm text-muted-foreground">{notice}</p> : null}
                  <Button type="submit" disabled={busy !== ''}>
                    {busy === 'password' ? 'Menyimpan…' : 'Ubah password'}
                  </Button>
                </form>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base">
                  <Server className="size-4 text-muted-foreground" /> Runtime & ENV
                </CardTitle>
                <CardDescription>Variabel lingkungan yang dibaca panel.</CardDescription>
              </CardHeader>
              <CardContent>
                <dl className="space-y-3">
                  {ENV_ROWS.map((row) => (
                    <div key={row.name} className="space-y-0.5">
                      <dt className="font-mono text-xs font-medium">{row.name}</dt>
                      <dd className="text-sm text-muted-foreground">{row.desc}</dd>
                    </div>
                  ))}
                </dl>
                <p className="mt-4 text-xs text-muted-foreground">
                  Contoh: <span className="font-mono">YHMD_INITIAL_PASS=rahasia npm run dev</span>
                </p>
              </CardContent>
            </Card>
          </div>
        </TabsContent>

        <TabsContent value="advanced" className="space-y-4">
          <Card>
            <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 space-y-0">
              <div>
                <CardTitle className="flex items-center gap-2 text-base">
                  <ShieldCheck className="size-4 text-emerald-400" /> yhmd.config.ts
                </CardTitle>
                <CardDescription>
                  Konfigurasi utama bot. Setiap simpan divalidasi TypeScript dan backup sebelumnya disimpan ke{' '}
                  <span className="font-mono">yhmd.config.ts.bak</span>.
                </CardDescription>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {configDirty ? (
                  <Badge variant="secondary">belum disimpan</Badge>
                ) : (
                  <Badge variant="outline">tersimpan</Badge>
                )}
                <Button size="sm" variant="outline" disabled={busy !== ''} onClick={() => void postConfig('config-check')}>
                  <RefreshCw className={`size-4 ${busy === 'check' ? 'animate-spin' : ''}`} /> Cek
                </Button>
                <Button size="sm" disabled={busy !== '' || !configDirty} onClick={() => void postConfig('config-save')}>
                  <Save className="size-4" /> Simpan
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={busy !== ''}
                  onClick={() => void call('restore', { kind: 'config-restore' })}
                >
                  <RotateCcw className="size-4" /> Restore .bak
                </Button>
                <Button size="sm" variant="ghost" disabled={busy !== ''} onClick={() => setConfigText(advanced?.config ?? '')}>
                  Reset editor
                </Button>
              </div>
            </CardHeader>
            <CardContent className="space-y-2">
              <div className="h-[30rem] overflow-hidden rounded-md border">
                <CodeEditor value={configText} language={languageFromPath('yhmd.config.ts')} onChange={setConfigText} />
              </div>
              {output ? (
                <pre className="max-h-48 overflow-auto whitespace-pre-wrap rounded-md border bg-muted/40 p-2 text-xs">
                  {output}
                </pre>
              ) : null}
              <p className="text-xs text-muted-foreground">
                Perubahan config baru berlaku setelah bot di-restart (Dashboard → Restart).
              </p>
            </CardContent>
          </Card>

          <div className="grid gap-4 xl:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base">
                  <SlidersHorizontal className="size-4 text-muted-foreground" /> Runtime
                </CardTitle>
                <CardDescription>Settings bot yang tersimpan di SQLite (berlaku langsung).</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="space-y-1.5">
                  <Label>Mode bot</Label>
                  <div className="flex items-center gap-2">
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
                  <Label htmlFor="adv-limit">Limit command default (per 10 menit)</Label>
                  <div className="flex items-center gap-2">
                    <Input
                      id="adv-limit"
                      type="number"
                      min={1}
                      className="w-32"
                      value={limit}
                      onChange={(e) => setLimit(e.target.value)}
                    />
                    <Button
                      size="sm"
                      disabled={busy !== '' || !limit}
                      onClick={() => void call('limit', { kind: 'setting', key: 'limit:default', value: Number(limit) })}
                    >
                      Simpan
                    </Button>
                  </div>
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base">
                  <Database className="size-4 text-muted-foreground" /> Info
                </CardTitle>
                <CardDescription>Lokasi data dan perilaku panel.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-2 text-sm text-muted-foreground">
                <p>
                  Database bot: <span className="font-mono text-foreground">{advanced?.dbPath ?? '…'}</span>
                </p>
                <p>
                  Config: <span className="font-mono text-foreground">~/yh-md/yhmd.config.ts</span>
                </p>
                <p>Perubahan file config butuh restart bot; settings runtime langsung berlaku.</p>
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Settings tersimpan</CardTitle>
              <CardDescription>
                Semua isi tabel <span className="font-mono">settings</span> bot. Ban, welcome, dan override limit
                dikelola dari Admin Control / plugin; di sini bisa dihapus.
              </CardDescription>
            </CardHeader>
            <CardContent className="max-h-[28rem] overflow-y-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Key</TableHead>
                    <TableHead className="w-24">Jenis</TableHead>
                    <TableHead>Value</TableHead>
                    <TableHead className="w-16 text-right">Aksi</TableHead>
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
                            title="Hapus setting"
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
                        Belum ada setting tersimpan.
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
                  <Database className="size-4 text-muted-foreground" /> Database Panel
                </CardTitle>
                <CardDescription>
                  Akun, password, sub-user, dan secret sesi panel disimpan di satu file SQLite. Ekspor kapan saja
                  sebagai cadangan, impor untuk memulihkannya.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <dl className="grid gap-3 text-sm sm:grid-cols-2">
                  <div className="space-y-0.5">
                    <dt className="text-xs text-muted-foreground">Lokasi file</dt>
                    <dd className="break-all font-mono text-xs">{dbInfo?.path ?? '…'}</dd>
                  </div>
                  <div className="space-y-0.5">
                    <dt className="text-xs text-muted-foreground">Ukuran</dt>
                    <dd className="font-mono text-xs">{dbInfo ? formatBytes(dbInfo.size) : '…'}</dd>
                  </div>
                  <div className="space-y-0.5">
                    <dt className="text-xs text-muted-foreground">Owner</dt>
                    <dd className="font-mono text-xs">{dbInfo?.owner ? `@${dbInfo.owner}` : '…'}</dd>
                  </div>
                  <div className="space-y-0.5">
                    <dt className="text-xs text-muted-foreground">Sub-user</dt>
                    <dd className="font-mono text-xs">{dbInfo ? `${dbInfo.subusers} akun` : '…'}</dd>
                  </div>
                  <div className="space-y-0.5 sm:col-span-2">
                    <dt className="text-xs text-muted-foreground">Terakhir diubah</dt>
                    <dd className="font-mono text-xs">
                      {dbInfo?.mtime ? new Date(dbInfo.mtime).toLocaleString('id-ID') : '…'}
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
                    <Download className="size-4" /> Ekspor .db
                  </Button>
                  <Button variant="ghost" size="sm" disabled={dbBusy !== ''} onClick={() => void loadDbInfo()}>
                    <RefreshCw className={`size-4 ${dbBusy === 'refresh' ? 'animate-spin' : ''}`} /> Muat ulang info
                  </Button>
                </div>

                <div className="space-y-2 rounded-md border p-3">
                  <Label htmlFor="db-import">Impor database (.db)</Label>
                  <div className="flex flex-wrap items-center gap-2">
                    <Input
                      id="db-import"
                      type="file"
                      accept=".db,application/x-sqlite3,application/vnd.sqlite3"
                      className="max-w-72"
                      onChange={(e) => setImportFile(e.target.files?.[0] ?? null)}
                    />
                    <Button size="sm" disabled={!importFile || dbBusy !== ''} onClick={() => void importDb()}>
                      <Upload className="size-4" /> {dbBusy === 'import' ? 'Mengimpor…' : 'Impor'}
                    </Button>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Hanya file .db panel Yh-MD yang diterima. Database saat ini dibackup ke{' '}
                    <span className="font-mono">panel.db.pre-import</span> sebelum diganti, lalu kamu perlu login
                    ulang.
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
