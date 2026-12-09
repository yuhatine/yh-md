'use client'

import dynamic from 'next/dynamic'
import { Card } from '@/components/ui/card'

const TerminalView = dynamic(
  () => import('@/components/panel/terminal-view').then((m) => m.TerminalView),
  {
    ssr: false,
    loading: () => (
      <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
        Memuat terminal…
      </div>
    )
  }
)

export default function TerminalPage() {
  return (
    <div className="flex h-[calc(100dvh-3rem)] flex-col gap-3">
      <div>
        <h1 className="text-xl font-semibold">Terminal</h1>
        <p className="text-sm text-muted-foreground">Terhubung ke pane tmux bot yang sedang berjalan.</p>
      </div>
      <Card className="min-h-0 flex-1 overflow-hidden p-0">
        <TerminalView />
      </Card>
    </div>
  )
}
