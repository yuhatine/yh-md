'use client'

import { useEffect, useState } from 'react'
import { KeyRound, Server } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { api } from '@/lib/client'

const ENV_ROWS = [
  { name: 'YHMD_INITIAL_PASS', desc: 'Password awal saat panel pertama kali dijalankan (default 123456).' },
  { name: 'YHMD_USERNAME', desc: 'Username login (default yh-md).' },
  { name: 'YHMD_TMUX_SESSION', desc: 'Nama sesi tmux bot (default yhmd).' },
  { name: 'YHMD_PROJECT_ROOT', desc: 'Root proyek bot (default folder induk web/).' },
  { name: 'PORT', desc: 'Port panel (default 7710).' }
]

export default function SettingsPage() {
  const [username, setUsername] = useState('')
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [confirm, setConfirm] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    api<{ username: string }>('/api/auth/me')
      .then((me) => setUsername(me.username))
      .catch(() => setNotice('Sesi tidak valid, silakan login ulang.'))
  }, [])

  async function changePassword(e: React.FormEvent) {
    e.preventDefault()
    if (next !== confirm) {
      setNotice('Konfirmasi password tidak cocok.')
      return
    }
    setBusy(true)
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
      setBusy(false)
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold">Pengaturan</h1>
        <p className="text-sm text-muted-foreground">Akun panel dan konfigurasi runtime.</p>
      </div>

      <div className="grid gap-4 xl:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <KeyRound className="size-4 text-muted-foreground" /> Akun
            </CardTitle>
            <CardDescription>
              Login sebagai <span className="font-medium text-foreground">@{username || '…'}</span>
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
              <Button type="submit" disabled={busy}>
                {busy ? 'Menyimpan…' : 'Ubah password'}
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
    </div>
  )
}
