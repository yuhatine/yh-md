'use client'

import dynamic from 'next/dynamic'
import { useCallback, useEffect, useRef, useState } from 'react'
import { AlertTriangle, Save, X } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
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
import { useI18n } from '@/components/panel/i18n-provider'
import type { FileContent } from '@/lib/types'
import { cn } from '@/lib/utils'

function EditorLoading() {
  const { t } = useI18n()
  return (
    <div className="flex h-full items-center justify-center text-sm text-muted-foreground">{t('editor.loading')}</div>
  )
}

const CodeEditor = dynamic(() => import('@/components/panel/code-editor').then((m) => m.CodeEditor), {
  ssr: false,
  loading: () => <EditorLoading />
})

/** Satu file yang dibuka di editor. */
export interface Tab {
  path: string
  /** isi editor saat ini (mungkin belum disimpan) */
  content: string
  /** isi terakhir yang tersimpan di disk */
  saved: string
  /** mtime disk saat dibuka/terakhir disimpan */
  diskMtime: number
  size: number
  binary: boolean
}

export const isDirty = (t: Tab): boolean => !t.binary && t.content !== t.saved

/** File swap (mirip Neovim): perubahan yang belum disimpan, dipindah dari tab. */
export interface Swap {
  path: string
  content: string
  saved: string
  diskMtime: number
  /** waktu swap dibuat */
  ts: number
}

const SWAP_KEY = 'yhmd:file-swaps'

function loadSwaps(): Swap[] {
  if (typeof window === 'undefined') return []
  try {
    const parsed = JSON.parse(window.localStorage.getItem(SWAP_KEY) ?? '[]') as unknown
    if (!Array.isArray(parsed)) return []
    return parsed.filter(
      (s): s is Swap =>
        !!s &&
        typeof (s as Swap).path === 'string' &&
        typeof (s as Swap).content === 'string' &&
        typeof (s as Swap).saved === 'string' &&
        typeof (s as Swap).ts === 'number'
    )
  } catch {
    return []
  }
}

function persistSwaps(swaps: Swap[]): void {
  if (typeof window === 'undefined') return
  try {
    if (swaps.length) window.localStorage.setItem(SWAP_KEY, JSON.stringify(swaps))
    else window.localStorage.removeItem(SWAP_KEY)
  } catch {
    // storage penuh / diblokir → abaikan
  }
}

function basename(path: string): string {
  return path.split('/').pop() || path
}

interface Props {
  /** path yang diminta dibuka dari file browser; diproses lalu dikosongkan lewat callback */
  requestedPath?: string | null
  onRequestedPathHandled?: () => void
}

/**
 * Editor multi tab dengan peringatan perubahan dan swap (mirip Neovim).
 *
 * - Membuka file lain tidak menutup tab yang sedang diedit.
 * - Menutup tab yang belum disimpan meminta konfirmasi; paksa tutup → swap.
 * - Swap disimpan di localStorage dan bisa dipulihkan setelah reload.
 */
export function FileTabs({ requestedPath, onRequestedPathHandled }: Props) {
  const { t } = useI18n()
  const [tabs, setTabs] = useState<Tab[]>([])
  const [activePath, setActivePath] = useState<string | null>(null)
  const [swaps, setSwaps] = useState<Swap[]>([])
  const [notice, setNotice] = useState('')
  const [confirm, setConfirm] = useState<{ path: string } | null>(null)
  const [saving, setSaving] = useState(false)
  const tabsRef = useRef(tabs)
  tabsRef.current = tabs

  useEffect(() => {
    setSwaps(loadSwaps())
  }, [])

  const active = tabs.find((t) => t.path === activePath) ?? null

  // Buka file yang diminta file browser (tanpa menutup tab lain).
  useEffect(() => {
    if (!requestedPath) return
    void openFile(requestedPath)
    onRequestedPathHandled?.()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [requestedPath])

  const updateTab = useCallback((path: string, patch: Partial<Tab>) => {
    setTabs((prev) => prev.map((t) => (t.path === path ? { ...t, ...patch } : t)))
  }, [])

  const addSwap = useCallback((swap: Swap) => {
    setSwaps((prev) => {
      const next = [swap, ...prev.filter((s) => s.path !== swap.path)]
      persistSwaps(next)
      return next
    })
  }, [])

  const removeSwap = useCallback((path: string) => {
    setSwaps((prev) => {
      const next = prev.filter((s) => s.path !== path)
      persistSwaps(next)
      return next
    })
  }, [])

  /** Buka file di tab baru, atau fokus tab yang sudah ada. */
  const openFile = useCallback(
    async (path: string) => {
      const existing = tabsRef.current.find((t) => t.path === path)
      if (existing) {
        setActivePath(path)
        return
      }
      try {
        const file = await api<FileContent>(`/api/file?path=${encodeURIComponent(path)}`)
        const tab: Tab = {
          path: file.path,
          content: file.content,
          saved: file.content,
          diskMtime: file.mtime,
          size: file.size,
          binary: file.binary
        }
        setTabs((prev) => (prev.some((t) => t.path === path) ? prev : [...prev, tab]))
        setActivePath(path)
        setNotice(file.binary ? t('editor.binaryNotice') : '')
      } catch (err) {
        setNotice((err as Error).message)
      }
    },
    []
  )

  /** Tutup tab; kalau kotor, minta konfirmasi dulu. */
  const closeTab = useCallback(
    (path: string, force = false) => {
      const tab = tabsRef.current.find((t) => t.path === path)
      if (!tab) return
      if (!force && isDirty(tab)) {
        setConfirm({ path })
        return
      }
      const remaining = tabsRef.current.filter((t) => t.path !== path)
      setTabs(remaining)
      if (activePath === path) setActivePath(remaining.length ? remaining[remaining.length - 1]!.path : null)
    },
    [activePath]
  )

  // Peringatan saat reload/keluar browser dengan tab yang belum disimpan.
  const dirtyCount = tabs.filter(isDirty).length
  useEffect(() => {
    if (!dirtyCount) return
    const handler = (e: BeforeUnloadEvent) => {
      e.preventDefault()
      e.returnValue = ''
    }
    window.addEventListener('beforeunload', handler)
    return () => window.removeEventListener('beforeunload', handler)
  }, [dirtyCount])

  async function save(path = activePath) {
    const tab = tabsRef.current.find((t) => t.path === path)
    if (!tab || tab.binary) return
    setSaving(true)
    try {
      await api('/api/file', { method: 'PUT', body: JSON.stringify({ path: tab.path, content: tab.content }) })
      updateTab(tab.path, { saved: tab.content })
      removeSwap(tab.path)
      setNotice(t('editor.savedNotice', { path: tab.path }))
    } catch (err) {
      setNotice((err as Error).message)
    } finally {
      setSaving(false)
    }
  }

  /** Paksa tutup tab kotor → simpan sebagai swap. */
  function forceClose(path: string) {
    const tab = tabsRef.current.find((t) => t.path === path)
    if (tab && isDirty(tab)) {
      addSwap({ path: tab.path, content: tab.content, saved: tab.saved, diskMtime: tab.diskMtime, ts: Date.now() })
      setNotice(t('editor.swapCreated', { path }))
    }
    closeTab(path, true)
  }

  async function restoreSwap(swap: Swap) {
    await openFile(swap.path)
    updateTab(swap.path, { content: swap.content })
    removeSwap(swap.path)
    setNotice(t('editor.swapRestored', { path: swap.path }))
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      {/* Tab bar */}
      <div className="flex items-center gap-1 overflow-x-auto border-b px-2 py-1">
        {tabs.length ? (
          tabs.map((tab) => (
            <div
              key={tab.path}
              className={cn(
                'group flex max-w-56 shrink-0 items-center gap-1 rounded-t border border-b-0 px-2 py-1 text-xs',
                tab.path === activePath ? 'bg-accent font-medium' : 'bg-muted/30 hover:bg-accent/50'
              )}
            >
              <button className="min-w-0 flex-1 truncate font-mono text-left" onClick={() => setActivePath(tab.path)}>
                {basename(tab.path)}
              </button>
              {isDirty(tab) ? (
                <span className="size-2 shrink-0 rounded-full bg-amber-400" title={t('config.unsaved')} />
              ) : null}
              <button
                className="shrink-0 rounded p-0.5 text-muted-foreground hover:bg-background hover:text-foreground"
                title={isDirty(tab) ? t('editor.closeUnsaved') : t('common.close')}
                onClick={() => closeTab(tab.path)}
              >
                <X className="size-3" />
              </button>
            </div>
          ))
        ) : (
          <span className="px-2 py-1 text-xs text-muted-foreground">{t('editor.noTabs')}</span>
        )}
      </div>

      {/* Toolbar tab aktif */}
      <div className="flex flex-wrap items-center gap-2 border-b px-3 py-1.5">
        <span className="min-w-0 flex-1 truncate font-mono text-xs">
          {active ? active.path : t('editor.pickFile')}
        </span>
        {active ? <Badge variant="outline">{languageFromPath(active.path)}</Badge> : null}
        {active && isDirty(active) ? (
          <Badge variant="secondary">
            <AlertTriangle className="size-3" /> {t('config.unsaved')}
          </Badge>
        ) : null}
        <Button size="sm" variant="outline" disabled={!active || saving || !isDirty(active)} onClick={() => void save()}>
          <Save className="size-4" /> {t('editor.save')}
        </Button>
      </div>

      {notice ? (
        <div className="flex items-center gap-2 border-b bg-muted/40 px-3 py-1 text-xs">
          <span className="flex-1 truncate">{notice}</span>
          <button onClick={() => setNotice('')} className="text-muted-foreground hover:text-foreground">
            <X className="size-3.5" />
          </button>
        </div>
      ) : null}

      {/* Swap list */}
      {swaps.length ? (
        <div className="space-y-1 border-b bg-amber-500/10 px-3 py-1.5">
          <p className="text-xs font-medium text-amber-500">
            {t('editor.swapBanner', { count: swaps.length })}
          </p>
          {swaps.map((s) => (
            <div key={s.path} className="flex items-center gap-2 text-xs">
              <span className="min-w-0 flex-1 truncate font-mono" title={s.path}>
                {s.path}
              </span>
              <Button size="sm" variant="outline" onClick={() => void restoreSwap(s)}>
                {t('editor.restore')}
              </Button>
              <Button size="sm" variant="ghost" onClick={() => removeSwap(s.path)}>
                {t('editor.discard')}
              </Button>
            </div>
          ))}
        </div>
      ) : null}

      {/* Editor */}
      <div className="min-h-0 flex-1">
        {active ? (
          active.binary ? (
            <div className="flex h-full items-center justify-center p-6 text-sm text-muted-foreground">
              {t('editor.binaryNotice')}
            </div>
          ) : (
            <CodeEditor
              value={active.content}
              language={languageFromPath(active.path)}
              onChange={(v) => updateTab(active.path, { content: v })}
            />
          )
        ) : (
          <div className="flex h-full items-center justify-center p-6 text-sm text-muted-foreground">
            {t('editor.openHint')}
          </div>
        )}
      </div>

      <AlertDialog open={confirm !== null} onOpenChange={(o) => !o && setConfirm(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('editor.confirmTitle')}</AlertDialogTitle>
            <AlertDialogDescription>
              {t('editor.confirmDesc', { path: confirm?.path ?? '' })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('editor.cancel')}</AlertDialogCancel>
            <AlertDialogAction
              className="bg-amber-500 text-black hover:bg-amber-500/90"
              onClick={() => {
                const path = confirm?.path
                setConfirm(null)
                if (path) forceClose(path)
              }}
            >
              {t('editor.forceClose')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}

/** Diekspor untuk dipakai halaman file browser. */
export const __test = { isDirty, loadSwaps }
