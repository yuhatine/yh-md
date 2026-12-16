'use client'

import { useEffect, useRef, useState } from 'react'
import { Terminal } from '@xterm/xterm'
import { FitAddon } from '@xterm/addon-fit'
import '@xterm/xterm/css/xterm.css'
import { Badge } from '@/components/ui/badge'
import { useI18n } from '@/components/panel/i18n-provider'

interface TerminalResponse {
  running: boolean
  session: string
  snapshot: string
}

export function TerminalView() {
  const { t } = useI18n()
  const containerRef = useRef<HTMLDivElement>(null)
  const [running, setRunning] = useState<boolean | null>(null)
  const [session, setSession] = useState('yhmd')

  useEffect(() => {
    const container = containerRef.current
    if (!container) return

    const term = new Terminal({
      fontSize: 13,
      fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
      cursorBlink: true,
      convertEol: true,
      scrollback: 5000,
      theme: {
        background: '#0b0f14',
        foreground: '#dbe4ee',
        cursor: '#4ade80',
        selectionBackground: '#264f78'
      }
    })
    const fit = new FitAddon()
    term.loadAddon(fit)
    term.open(container)
    fit.fit()

    let alive = true
    let last = ''

    const resize = () => fit.fit()
    const observer = new ResizeObserver(resize)
    observer.observe(container)
    window.addEventListener('resize', resize)

    const disposable = term.onData((data) => {
      void fetch('/api/terminal', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ data })
      })
    })

    async function tick() {
      const res = await fetch('/api/terminal')
        .then((r) => (r.ok ? (r.json() as Promise<TerminalResponse>) : null))
        .catch(() => null)
      if (!alive || !res) return
      setRunning(res.running)
      setSession(res.session)
      if (res.running && res.snapshot !== last) {
        last = res.snapshot
        term.write('\x1b[2J\x1b[H')
        term.write(res.snapshot)
      }
      if (!res.running) last = ''
    }

    void tick()
    const timer = setInterval(() => void tick(), 1200)

    return () => {
      alive = false
      clearInterval(timer)
      observer.disconnect()
      window.removeEventListener('resize', resize)
      disposable.dispose()
      term.dispose()
    }
  }, [])

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex items-center gap-2 border-b px-3 py-2 text-xs text-muted-foreground">
        <Badge variant={running ? 'default' : 'secondary'}>
          {running ? t('dashboard.running') : t('dashboard.stopped')}
        </Badge>
        <span className="font-mono">tmux:{session}</span>
        <span className="ml-auto hidden sm:inline">{t('terminal.hint')}</span>
      </div>
      <div ref={containerRef} className="min-h-0 flex-1 p-2" />
    </div>
  )
}
