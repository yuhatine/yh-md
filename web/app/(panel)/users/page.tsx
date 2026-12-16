'use client'

import { useCallback, useEffect, useState } from 'react'
import { KeyRound, Pencil, Plus, RefreshCw, ShieldCheck, Trash2, UserCog, UserX } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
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
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { api } from '@/lib/client'
import { useI18n } from '@/components/panel/i18n-provider'
import type { UsersData } from '@/lib/types'

interface ScopeOption {
  key: string
  label: string
  desc: string
}

function ScopePicker({
  options,
  value,
  onChange,
  allowed
}: {
  options: ScopeOption[]
  value: string[]
  onChange: (next: string[]) => void
  /** scope yang boleh diberikan (untuk sub-user pengelola) */
  allowed?: string[]
}) {
  return (
    <div className="grid gap-2 sm:grid-cols-2">
      {options.map((s) => {
        const checked = value.includes(s.key)
        const disabled = allowed !== undefined && !allowed.includes(s.key) && !checked
        return (
          <label
            key={s.key}
            className={`flex items-start gap-2 rounded-md border p-2 text-sm ${
              disabled ? 'opacity-50' : 'cursor-pointer hover:bg-accent/50'
            }`}
          >
            <input
              type="checkbox"
              className="mt-0.5 accent-emerald-500"
              checked={checked}
              disabled={disabled}
              onChange={() =>
                onChange(checked ? value.filter((k) => k !== s.key) : [...value, s.key])
              }
            />
            <span className="min-w-0">
              <span className="font-medium">{s.label}</span>
              <span className="block text-xs text-muted-foreground">{s.desc}</span>
            </span>
          </label>
        )
      })}
    </div>
  )
}

export default function UsersPage() {
  const { t } = useI18n()
  const [data, setData] = useState<UsersData | null>(null)
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState('')
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [createScopes, setCreateScopes] = useState<string[]>([])
  const [editing, setEditing] = useState<{ username: string; scopes: string[]; password: string } | null>(null)
  const [deleting, setDeleting] = useState<string | null>(null)

  const load = useCallback(async () => {
    try {
      setData(await api<UsersData>('/api/users'))
    } catch (err) {
      setNotice((err as Error).message)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  async function send(label: string, fn: () => Promise<unknown>) {
    setBusy(label)
    setNotice('')
    try {
      await fn()
      await load()
    } catch (err) {
      setNotice((err as Error).message)
    } finally {
      setBusy('')
    }
  }

  async function create(e: React.FormEvent) {
    e.preventDefault()
    await send('create', async () => {
      await api('/api/users', {
        method: 'POST',
        body: JSON.stringify({ username, password, scopes: createScopes })
      })
      setNotice(t('users.created', { name: username }))
      setUsername('')
      setPassword('')
      setCreateScopes([])
    })
  }

  async function saveEdit() {
    if (!editing) return
    await send('edit', async () => {
      await api('/api/users', {
        method: 'PATCH',
        body: JSON.stringify({
          username: editing.username,
          scopes: editing.scopes,
          ...(editing.password ? { password: editing.password } : {})
        })
      })
      setNotice(t('users.updated', { name: editing.username }))
      setEditing(null)
    })
  }

  async function toggleDisabled(name: string, disabled: boolean) {
    await send(`toggle-${name}`, async () => {
      await api('/api/users', { method: 'PATCH', body: JSON.stringify({ username: name, disabled }) })
      setNotice(disabled ? t('users.disabledNotice', { name }) : t('users.enabled', { name }))
    })
  }

  async function remove(name: string) {
    await send(`delete-${name}`, async () => {
      await api(`/api/users?username=${encodeURIComponent(name)}`, { method: 'DELETE' })
      setNotice(t('users.deleted', { name }))
      setDeleting(null)
    })
  }

  const options = data?.scopes ?? []
  const allowedForMe = data && data.me.role === 'owner' ? undefined : data?.me.scopes
  const scopeLabel = (key: string) => options.find((s) => s.key === key)?.label ?? key

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-xl font-semibold">
            <UserCog className="size-5 text-emerald-400" /> {t('users.title')}
          </h1>
          <p className="text-sm text-muted-foreground">
            {t('users.subtitle', { owner: `@${data?.owner ?? '…'}` })}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Badge variant="outline">
            {data?.me.role === 'owner'
              ? t('users.loggedAsOwner')
              : t('users.loggedAs', { username: data?.me.username ?? '' })}
          </Badge>
          <Button size="sm" variant="outline" onClick={() => void load()}>
            <RefreshCw className="size-4" /> {t('common.refresh')}
          </Button>
        </div>
      </div>

      {notice ? <p className="text-sm text-muted-foreground">{notice}</p> : null}

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Plus className="size-4 text-muted-foreground" /> {t('users.createTitle')}
          </CardTitle>
          <CardDescription>{t('users.createDesc')}</CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={create} className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="new-username">{t('users.username')}</Label>
                <Input
                  id="new-username"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="admin-yh"
                  minLength={3}
                  required
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="new-password">{t('users.password')}</Label>
                <Input
                  id="new-password"
                  type="password"
                  autoComplete="new-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  minLength={8}
                  required
                />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label>{t('users.scope')}</Label>
              <ScopePicker
                options={options}
                value={createScopes}
                onChange={setCreateScopes}
                allowed={allowedForMe}
              />
            </div>
            <Button type="submit" disabled={busy !== '' || !username.trim() || !password}>
              <Plus className="size-4" /> {t('users.create')}
            </Button>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t('users.listTitle')}</CardTitle>
          <CardDescription>{t('users.listDesc')}</CardDescription>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t('users.username')}</TableHead>
                <TableHead>{t('users.scope')}</TableHead>
                <TableHead className="w-24">{t('common.status')}</TableHead>
                <TableHead className="w-48 text-right">{t('users.actions')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              <TableRow>
                <TableCell className="font-mono">
                  <ShieldCheck className="mr-1 inline size-3.5 text-emerald-400" />
                  {data?.owner}
                </TableCell>
                <TableCell>
                  <Badge>{t('users.ownerAllScopes')}</Badge>
                </TableCell>
                <TableCell>
                  <Badge variant="secondary">{t('users.active')}</Badge>
                </TableCell>
                <TableCell className="text-right text-xs text-muted-foreground">{t('users.primaryAccount')}</TableCell>
              </TableRow>
              {data?.users.length ? (
                data.users.map((u) => (
                  <TableRow key={u.username}>
                    <TableCell className="font-mono">{u.username}</TableCell>
                    <TableCell>
                      <div className="flex max-w-80 flex-wrap gap-1">
                        {u.scopes.length ? (
                          u.scopes.map((s) => (
                            <Badge key={s} variant="outline" className="text-[10px]">
                              {scopeLabel(s)}
                            </Badge>
                          ))
                        ) : (
                          <span className="text-xs text-muted-foreground">{t('users.noScopes')}</span>
                        )}
                      </div>
                    </TableCell>
                    <TableCell>
                      {u.disabled ? <Badge variant="destructive">{t('users.disabled')}</Badge> : <Badge variant="secondary">{t('users.active')}</Badge>}
                    </TableCell>
                    <TableCell className="text-right">
                      <Button
                        size="icon"
                        variant="ghost"
                        title={t('users.editScope')}
                        disabled={busy !== ''}
                        onClick={() => setEditing({ username: u.username, scopes: u.scopes, password: '' })}
                      >
                        <Pencil className="size-4" />
                      </Button>
                      <Button
                        size="icon"
                        variant="ghost"
                        title={u.disabled ? t('users.enable') : t('users.disable')}
                        disabled={busy !== ''}
                        onClick={() => void toggleDisabled(u.username, !u.disabled)}
                      >
                        <UserX className="size-4" />
                      </Button>
                      <Button
                        size="icon"
                        variant="ghost"
                        title={t('common.delete')}
                        disabled={busy !== ''}
                        onClick={() => setDeleting(u.username)}
                      >
                        <Trash2 className="size-4" />
                      </Button>
                    </TableCell>
                  </TableRow>
                ))
              ) : (
                <TableRow>
                  <TableCell colSpan={4} className="text-center text-muted-foreground">
                    {t('users.empty')}
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <Dialog open={editing !== null} onOpenChange={(o) => !o && setEditing(null)}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>{t('users.editTitle')}</DialogTitle>
            <DialogDescription>
              <span className="font-mono">{editing?.username}</span> · {t('users.editDesc')}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label>{t('users.scope')}</Label>
              <ScopePicker
                options={options}
                value={editing?.scopes ?? []}
                onChange={(scopes) => setEditing((e) => (e ? { ...e, scopes } : e))}
                allowed={allowedForMe}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="edit-password">
                <KeyRound className="mr-1 inline size-3.5" /> {t('users.newPassword')}
              </Label>
              <Input
                id="edit-password"
                type="password"
                autoComplete="new-password"
                value={editing?.password ?? ''}
                onChange={(e) => setEditing((ed) => (ed ? { ...ed, password: e.target.value } : ed))}
                minLength={8}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setEditing(null)}>
              {t('common.cancel')}
            </Button>
            <Button disabled={busy !== ''} onClick={() => void saveEdit()}>
              {t('common.save')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={deleting !== null} onOpenChange={(o) => !o && setDeleting(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('users.deleteTitle', { name: deleting ?? '' })}</AlertDialogTitle>
            <AlertDialogDescription>
              {t('users.deleteDesc')}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('common.cancel')}</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-white hover:bg-destructive/90"
              onClick={() => deleting && void remove(deleting)}
            >
              {t('common.delete')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
