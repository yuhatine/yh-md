'use client'

import dynamic from 'next/dynamic'
import { useCallback, useEffect, useState } from 'react'
import {
  ArrowUp,
  File as FileIcon,
  FilePlus2,
  Folder,
  FolderPlus,
  Pencil,
  RefreshCw,
  Save,
  Trash2,
  X
} from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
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
import { languageFromPath } from '@/lib/language'
import type { DirListing, FileContent } from '@/lib/types'
import { cn } from '@/lib/utils'

const CodeEditor = dynamic(() => import('@/components/panel/code-editor').then((m) => m.CodeEditor), {
  ssr: false,
  loading: () => (
    <div className="flex h-full items-center justify-center text-sm text-muted-foreground">Memuat editor…</div>
  )
})

type PromptMode = 'file' | 'dir' | 'rename'

function formatSize(n: number): string {
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`
  return `${(n / 1024 / 1024).toFixed(1)} MB`
}

export default function FilesPage() {
  const [cwd, setCwd] = useState('')
  const [listing, setListing] = useState<DirListing | null>(null)
  const [open, setOpen] = useState<FileContent | null>(null)
  const [content, setContent] = useState('')
  const [dirty, setDirty] = useState(false)
  const [notice, setNotice] = useState('')
  const [prompt, setPrompt] = useState<{ mode: PromptMode; value: string } | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<string | null>(null)
  const [pendingOpen, setPendingOpen] = useState<string | null>(null)

  const loadDir = useCallback(async (path: string) => {
    try {
      setListing(await api<DirListing>(`/api/files?path=${encodeURIComponent(path)}`))
      setCwd(path)
    } catch (err) {
      setNotice((err as Error).message)
    }
  }, [])

  useEffect(() => {
    void loadDir('')
  }, [loadDir])

  async function loadFile(path: string) {
    try {
      const file = await api<FileContent>(`/api/file?path=${encodeURIComponent(path)}`)
      setOpen(file)
      setContent(file.content)
      setDirty(false)
      setPendingOpen(null)
      setNotice(file.binary ? 'File biner tidak bisa diedit di sini.' : '')
    } catch (err) {
      setNotice((err as Error).message)
    }
  }

  function openEntry(path: string) {
    if (dirty) {
      setPendingOpen(path)
      return
    }
    void loadFile(path)
  }

  async function save() {
    if (!open || open.binary) return
    try {
      await api('/api/file', {
        method: 'PUT',
        body: JSON.stringify({ path: open.path, content })
      })
      setDirty(false)
      setNotice(`Tersimpan: ${open.path}`)
    } catch (err) {
      setNotice((err as Error).message)
    }
  }

  async function submitPrompt() {
    if (!prompt) return
    const value = prompt.value.trim()
    if (!value) return
    try {
      if (prompt.mode === 'rename') {
        if (!open) return
        const dir = open.path.split('/').slice(0, -1).join('/')
        const to = dir ? `${dir}/${value}` : value
        await api('/api/files', {
          method: 'POST',
          body: JSON.stringify({ action: 'rename', path: open.path, to })
        })
        setOpen(null)
        setContent('')
        setDirty(false)
        setNotice(`Diubah nama: ${open.path} → ${to}`)
      } else {
        const path = cwd ? `${cwd}/${value}` : value
        await api('/api/files', {
          method: 'POST',
          body: JSON.stringify({ action: prompt.mode === 'file' ? 'create' : 'mkdir', path })
        })
        setNotice(`Dibuat: ${path}`)
      }
      setPrompt(null)
      await loadDir(cwd)
    } catch (err) {
      setNotice((err as Error).message)
    }
  }

  async function doDelete(path: string) {
    try {
      await api(`/api/file?path=${encodeURIComponent(path)}`, { method: 'DELETE' })
      if (open?.path === path) {
        setOpen(null)
        setContent('')
        setDirty(false)
      }
      setDeleteTarget(null)
      setNotice(`Dihapus: ${path}`)
      await loadDir(cwd)
    } catch (err) {
      setNotice((err as Error).message)
    }
  }

  const parts = cwd.split('/').filter(Boolean)

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold">File Browser</h1>
          <p className="text-sm text-muted-foreground">
            Jelajahi dan edit file proyek (root: <span className="font-mono">~/yh-md</span>).
          </p>
        </div>
        {notice ? (
          <div className="flex items-center gap-2 rounded-md border bg-muted/40 px-3 py-1.5 text-xs">
            <span className="max-w-[28rem] truncate">{notice}</span>
            <button onClick={() => setNotice('')} className="text-muted-foreground hover:text-foreground">
              <X className="size-3.5" />
            </button>
          </div>
        ) : null}
      </div>

      <div className="grid gap-4 lg:grid-cols-[22rem_1fr]">
        <Card className="flex h-[calc(100dvh-11rem)] min-h-[26rem] flex-col">
          <CardHeader className="flex flex-row items-center gap-1 space-y-0 border-b px-3 py-2">
            <Button
              size="icon"
              variant="ghost"
              disabled={!cwd}
              onClick={() => void loadDir(parts.slice(0, -1).join('/'))}
            >
              <ArrowUp className="size-4" />
            </Button>
            <Button size="icon" variant="ghost" onClick={() => void loadDir(cwd)}>
              <RefreshCw className="size-4" />
            </Button>
            <div className="flex-1" />
            <Button size="icon" variant="ghost" onClick={() => setPrompt({ mode: 'file', value: '' })}>
              <FilePlus2 className="size-4" />
            </Button>
            <Button size="icon" variant="ghost" onClick={() => setPrompt({ mode: 'dir', value: '' })}>
              <FolderPlus className="size-4" />
            </Button>
          </CardHeader>
          <div className="flex flex-wrap items-center gap-1 border-b px-3 py-1.5 text-xs">
            <button
              onClick={() => void loadDir('')}
              className="rounded px-1.5 py-0.5 font-mono hover:bg-accent"
            >
              root
            </button>
            {parts.map((part, i) => {
              const path = parts.slice(0, i + 1).join('/')
              return (
                <span key={path} className="flex items-center gap-1">
                  <span className="text-muted-foreground">/</span>
                  <button
                    onClick={() => void loadDir(path)}
                    className="rounded px-1.5 py-0.5 font-mono hover:bg-accent"
                  >
                    {part}
                  </button>
                </span>
              )
            })}
          </div>
          <CardContent className="min-h-0 flex-1 overflow-y-auto p-2">
            {listing?.entries.length ? (
              listing.entries.map((e) => (
                <button
                  key={e.path}
                  onClick={() => (e.type === 'dir' ? void loadDir(e.path) : openEntry(e.path))}
                  className={cn(
                    'flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-sm hover:bg-accent',
                    open?.path === e.path && 'bg-accent'
                  )}
                >
                  {e.type === 'dir' ? (
                    <Folder className="size-4 shrink-0 text-sky-400" />
                  ) : (
                    <FileIcon className="size-4 shrink-0 text-muted-foreground" />
                  )}
                  <span className="flex-1 truncate font-mono text-xs">{e.name}</span>
                  {e.type === 'file' ? (
                    <span className="text-[10px] text-muted-foreground">{formatSize(e.size)}</span>
                  ) : null}
                </button>
              ))
            ) : (
              <p className="p-3 text-sm text-muted-foreground">Folder kosong.</p>
            )}
          </CardContent>
        </Card>

        <Card className="flex h-[calc(100dvh-11rem)] min-h-[26rem] flex-col overflow-hidden">
          <div className="flex flex-wrap items-center gap-2 border-b px-3 py-2">
            <span className="min-w-0 flex-1 truncate font-mono text-xs">
              {open ? open.path : 'Belum ada file dibuka'}
            </span>
            {open ? <Badge variant="outline">{languageFromPath(open.path)}</Badge> : null}
            {dirty ? <Badge variant="secondary">belum disimpan</Badge> : null}
            <Button size="sm" variant="outline" disabled={!open || !dirty} onClick={() => void save()}>
              <Save className="size-4" /> Simpan
            </Button>
            <Button
              size="icon"
              variant="ghost"
              disabled={!open}
              onClick={() =>
                setPrompt({ mode: 'rename', value: open?.path.split('/').pop() ?? '' })
              }
            >
              <Pencil className="size-4" />
            </Button>
            <Button
              size="icon"
              variant="ghost"
              disabled={!open}
              onClick={() => open && setDeleteTarget(open.path)}
            >
              <Trash2 className="size-4" />
            </Button>
            <Button
              size="icon"
              variant="ghost"
              disabled={!open}
              onClick={() => {
                setOpen(null)
                setContent('')
                setDirty(false)
              }}
            >
              <X className="size-4" />
            </Button>
          </div>
          <div className="min-h-0 flex-1">
            {open ? (
              open.binary ? (
                <div className="flex h-full items-center justify-center p-6 text-sm text-muted-foreground">
                  File biner ({formatSize(open.size)}) tidak bisa diedit di sini.
                </div>
              ) : (
                <CodeEditor
                  value={content}
                  language={languageFromPath(open.path)}
                  onChange={(v) => {
                    setContent(v)
                    setDirty(true)
                  }}
                />
              )
            ) : (
              <div className="flex h-full items-center justify-center p-6 text-sm text-muted-foreground">
                Pilih file dari daftar untuk mulai mengedit.
              </div>
            )}
          </div>
        </Card>
      </div>

      <Dialog open={prompt !== null} onOpenChange={(o) => !o && setPrompt(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {prompt?.mode === 'file'
                ? 'File baru'
                : prompt?.mode === 'dir'
                  ? 'Folder baru'
                  : 'Ubah nama file'}
            </DialogTitle>
          </DialogHeader>
          <form
            onSubmit={(e) => {
              e.preventDefault()
              void submitPrompt()
            }}
            className="space-y-4"
          >
            <div className="space-y-1.5">
              <Label htmlFor="prompt-value">Nama</Label>
              <Input
                id="prompt-value"
                autoFocus
                value={prompt?.value ?? ''}
                onChange={(e) =>
                  setPrompt((p) => (p ? { ...p, value: e.target.value } : p))
                }
                placeholder={prompt?.mode === 'rename' ? 'nama-baru.ts' : 'nama-file.ts'}
              />
            </div>
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={() => setPrompt(null)}>
                Batal
              </Button>
              <Button type="submit">Simpan</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <AlertDialog open={deleteTarget !== null} onOpenChange={(o) => !o && setDeleteTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Hapus {deleteTarget}?</AlertDialogTitle>
            <AlertDialogDescription>
              File atau folder akan dihapus permanen. Tindakan ini tidak bisa dibatalkan.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Batal</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-white hover:bg-destructive/90"
              onClick={() => deleteTarget && void doDelete(deleteTarget)}
            >
              Hapus
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={pendingOpen !== null} onOpenChange={(o) => !o && setPendingOpen(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Perubahan belum disimpan</AlertDialogTitle>
            <AlertDialogDescription>
              Buka file lain dan buang perubahan pada <span className="font-mono">{open?.path}</span>?
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Batal</AlertDialogCancel>
            <AlertDialogAction onClick={() => pendingOpen && void loadFile(pendingOpen)}>
              Buang & buka
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
