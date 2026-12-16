'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { Check, ChevronDown, Hash, Megaphone, Search, Users, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useI18n } from '@/components/panel/i18n-provider'
import type { MessageTargets } from '@/lib/types'

type Kind = 'group' | 'channel' | 'number'

interface Item {
  id: string
  name: string | null
  kind: Kind
  short: string
}

const KIND_META: Record<Kind, { labelKey: string; icon: typeof Users; tone: string }> = {
  group: { labelKey: 'picker.group', icon: Users, tone: 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400' },
  channel: { labelKey: 'picker.channel', icon: Megaphone, tone: 'bg-sky-500/10 text-sky-600 dark:text-sky-400' },
  number: { labelKey: 'picker.number', icon: Hash, tone: 'bg-amber-500/10 text-amber-600 dark:text-amber-400' }
}

const ORDER: Kind[] = ['group', 'channel', 'number']

function shortId(id: string): string {
  return id.replace(/@(s\.whatsapp\.net|g\.us|newsletter|lid)$/i, '')
}

function buildItems(targets: MessageTargets | null): Item[] {
  if (!targets) return []
  const map: Record<Kind, { id: string; name: string | null }[]> = {
    group: targets.groups,
    channel: targets.channels,
    number: targets.numbers
  }
  return ORDER.flatMap((kind) =>
    map[kind].map((t) => ({ id: t.id, name: t.name, kind, short: shortId(t.id) }))
  )
}

function ItemIcon({ kind, className }: { kind: Kind; className?: string }) {
  const Icon = KIND_META[kind].icon
  return <Icon className={className} />
}

export interface TargetPickerProps {
  targets: MessageTargets | null
  value: string
  onChange: (id: string) => void
  disabled?: boolean
  placeholder?: string
  id?: string
}

export function TargetPicker({
  targets,
  value,
  onChange,
  disabled,
  placeholder,
  id
}: TargetPickerProps) {
  const { t } = useI18n()
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<Kind | 'all'>('all')
  const [active, setActive] = useState(0)
  const rootRef = useRef<HTMLDivElement>(null)
  const searchRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLDivElement>(null)

  const items = useMemo(() => buildItems(targets), [targets])
  const selected = items.find((i) => i.id === value) ?? null

  const counts = useMemo(() => {
    const c: Record<Kind, number> = { group: 0, channel: 0, number: 0 }
    for (const i of items) c[i.kind]++
    return c
  }, [items])

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase()
    return items.filter((i) => {
      if (filter !== 'all' && i.kind !== filter) return false
      if (!q) return true
      return (i.name ?? '').toLowerCase().includes(q) || i.id.toLowerCase().includes(q)
    })
  }, [items, filter, query])

  // tutup saat klik di luar
  useEffect(() => {
    if (!open) return
    function onDown(e: MouseEvent) {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', onDown)
    return () => document.removeEventListener('mousedown', onDown)
  }, [open])

  // reset pencarian & fokus saat dibuka
  useEffect(() => {
    if (!open) return
    setQuery('')
    setActive(0)
    const t = setTimeout(() => searchRef.current?.focus(), 0)
    return () => clearTimeout(t)
  }, [open])

  useEffect(() => setActive(0), [query, filter])

  useEffect(() => {
    if (!open) return
    const el = listRef.current?.querySelector<HTMLElement>(`[data-index="${active}"]`)
    el?.scrollIntoView({ block: 'nearest' })
  }, [active, open])

  useEffect(() => {
    if (disabled) setOpen(false)
  }, [disabled])

  function choose(item: Item) {
    onChange(item.id)
    setOpen(false)
  }

  function onTriggerKeyDown(e: React.KeyboardEvent) {
    if (disabled) return
    if (e.key === 'ArrowDown' || e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      setOpen(true)
    } else if (e.key === 'Escape') {
      setOpen(false)
    }
  }

  function onSearchKeyDown(e: React.KeyboardEvent) {
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setActive((i) => Math.min(visible.length - 1, i + 1))
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setActive((i) => Math.max(0, i - 1))
    } else if (e.key === 'Enter') {
      e.preventDefault()
      const item = visible[active]
      if (item) choose(item)
    } else if (e.key === 'Escape') {
      e.preventDefault()
      setOpen(false)
    }
  }

  const meta = selected ? KIND_META[selected.kind] : null

  return (
    <div ref={rootRef} className="space-y-1.5">
      <button
        id={id}
        type="button"
        role="combobox"
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-controls={open ? `${id}-listbox` : undefined}
        disabled={disabled}
        onClick={() => setOpen((v) => !v)}
        onKeyDown={onTriggerKeyDown}
        className={cn(
          'flex h-9 w-full min-w-0 items-center gap-2 rounded-md border bg-background px-3 text-left text-sm shadow-xs transition-colors outline-none',
          'hover:bg-accent/40 focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30',
          open && 'border-ring ring-2 ring-ring/30',
          'disabled:pointer-events-none disabled:opacity-50'
        )}
      >
        {selected && meta ? (
          <>
            <span className={cn('flex size-5 shrink-0 items-center justify-center rounded', meta.tone)}>
              <ItemIcon kind={selected.kind} className="size-3" />
            </span>
            <span className="min-w-0 flex-1 truncate">{selected.name ?? selected.short}</span>
            <span className="hidden shrink-0 font-mono text-xs text-muted-foreground sm:inline">
              {selected.short}
            </span>
          </>
        ) : (
          <span className="flex-1 truncate text-muted-foreground">{placeholder ?? t('picker.placeholder')}</span>
        )}
        <ChevronDown className={cn('size-4 shrink-0 text-muted-foreground transition-transform', open && 'rotate-180')} />
      </button>

      {open ? (
        <div className="overflow-hidden rounded-md border bg-card shadow-sm">
          <div className="flex items-center gap-2 border-b px-2.5 py-2">
            <Search className="size-4 shrink-0 text-muted-foreground" />
            <input
              ref={searchRef}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={onSearchKeyDown}
              placeholder={t('picker.search')}
              className="h-6 min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-muted-foreground md:text-sm"
            />
            {query ? (
              <button
                type="button"
                aria-label={t('picker.clearSearch')}
                onClick={() => {
                  setQuery('')
                  searchRef.current?.focus()
                }}
                className="rounded p-0.5 text-muted-foreground hover:bg-accent hover:text-foreground"
              >
                <X className="size-3.5" />
              </button>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center gap-1 border-b px-2.5 py-1.5">
            {(['all', ...ORDER] as const).map((k) => {
              const label = k === 'all' ? t('picker.all') : t(KIND_META[k].labelKey)
              const count = k === 'all' ? items.length : counts[k]
              const on = filter === k
              return (
                <button
                  key={k}
                  type="button"
                  onClick={() => setFilter(k)}
                  className={cn(
                    'rounded-full border px-2 py-0.5 text-xs transition-colors',
                    on
                      ? 'border-transparent bg-primary text-primary-foreground'
                      : 'text-muted-foreground hover:bg-accent hover:text-foreground'
                  )}
                >
                  {label}
                  <span className={cn('ml-1 tabular-nums', on ? 'opacity-80' : 'opacity-60')}>{count}</span>
                </button>
              )
            })}
          </div>

          <div
            ref={listRef}
            id={`${id}-listbox`}
            role="listbox"
            aria-label={t('picker.list')}
            className="max-h-64 overflow-y-auto p-1"
          >
            {visible.length ? (
              visible.map((item, index) => {
                const isSelected = item.id === value
                const showHeader = filter === 'all' && (index === 0 || visible[index - 1].kind !== item.kind)
                return (
                  <div key={item.id}>
                    {showHeader ? (
                      <p className="px-2 pt-2 pb-1 text-[11px] font-medium tracking-wide text-muted-foreground uppercase">
                        {t(KIND_META[item.kind].labelKey)}
                      </p>
                    ) : null}
                    <button
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      data-index={index}
                      onMouseMove={() => setActive(index)}
                      onClick={() => choose(item)}
                      className={cn(
                        'flex w-full items-center gap-2 rounded-sm px-2 py-1.5 text-left text-sm',
                        active === index && 'bg-accent text-accent-foreground',
                        isSelected && 'font-medium'
                      )}
                    >
                      <ItemIcon kind={item.kind} className="size-4 shrink-0 text-muted-foreground" />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate">{item.name ?? item.short}</span>
                        <span className="block truncate font-mono text-xs text-muted-foreground">{item.id}</span>
                      </span>
                      {isSelected ? <Check className="size-4 shrink-0" /> : null}
                    </button>
                  </div>
                )
              })
            ) : (
              <p className="px-2 py-6 text-center text-sm text-muted-foreground">
                {items.length ? t('picker.noMatch') : t('picker.notLoaded')}
              </p>
            )}
          </div>

          <div className="flex items-center justify-between border-t px-2.5 py-1.5 text-[11px] text-muted-foreground">
            <span>
              {t('picker.summary', {
                groups: counts.group,
                channels: counts.channel,
                numbers: counts.number
              })}
            </span>
            <span className="hidden sm:inline">{t('picker.hint')}</span>
          </div>
        </div>
      ) : null}
    </div>
  )
}
