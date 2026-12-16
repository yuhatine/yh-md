'use client'

import { useCallback, useEffect, useState } from 'react'
import { ArrowUp, File as FileIcon, FilePlus2, Folder, FolderPlus, RefreshCw, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader } from '@/components/ui/card'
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
import { FileTabs } from '@/components/panel/file-tabs'
import { api } from '@/lib/client'
import { useI18n } from '@/components/panel/i18n-provider'
import type { DirListing } from '@/lib/types'
import { cn } from '@/lib/utils'

type PromptMode = 'file' | 'dir'

function formatSize(n: number): string {
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`
  return `${(n / 1024 / 1024).toFixed(1)} MB`
}

export default function FilesPage() {
  const { t } = useI18n()
  const [cwd, setCwd] = useState('')
  const [listing, setListing] = useState<DirListing | null>(null)
  const [openPath, setOpenPath] = useState<string | null>(null)
  const [notice, setNotice] = useState('')
  const [prompt, setPrompt] = useState<{ mode: PromptMode; value: string } | null>(null)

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

  async function submitPrompt() {
    if (!prompt) return
    const value = prompt.value.trim()
    if (!value) return
    try {
      const path = cwd ? `${cwd}/${value}` : value
      await api('/api/files', {
        method: 'POST',
        body: JSON.stringify({ action: prompt.mode === 'file' ? 'create' : 'mkdir', path })
      })
      setNotice(t('files.created', { path }))
      setPrompt(null)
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
          <h1 className="text-xl font-semibold">{t('files.title')}</h1>
          <p className="text-sm text-muted-foreground">
            {t('files.subtitle')} <span className="font-mono">(~/yh-md)</span>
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
                  onClick={() => (e.type === 'dir' ? void loadDir(e.path) : setOpenPath(e.path))}
                  className={cn(
                    'flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-sm hover:bg-accent',
                    openPath === e.path && 'bg-accent'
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
              <p className="p-3 text-sm text-muted-foreground">{t('files.empty')}</p>
            )}
          </CardContent>
        </Card>

        <Card className="flex h-[calc(100dvh-11rem)] min-h-[26rem] flex-col overflow-hidden">
          <FileTabs requestedPath={openPath} onRequestedPathHandled={() => setOpenPath(null)} />
        </Card>
      </div>

      <Dialog open={prompt !== null} onOpenChange={(o) => !o && setPrompt(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{prompt?.mode === 'file' ? t('files.newFile') : t('files.newFolder')}</DialogTitle>
          </DialogHeader>
          <form
            onSubmit={(e) => {
              e.preventDefault()
              void submitPrompt()
            }}
            className="space-y-4"
          >
            <div className="space-y-1.5">
              <Label htmlFor="prompt-value">{t('files.name')}</Label>
              <Input
                id="prompt-value"
                autoFocus
                value={prompt?.value ?? ''}
                onChange={(e) =>
                  setPrompt((p) => (p ? { ...p, value: e.target.value } : p))
                }
                placeholder="nama-file.ts"
              />
            </div>
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={() => setPrompt(null)}>
                {t('common.cancel')}
              </Button>
              <Button type="submit">{t('common.save')}</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  )
}
