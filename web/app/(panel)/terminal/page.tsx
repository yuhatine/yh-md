'use client'

import dynamic from 'next/dynamic'
import { Card } from '@/components/ui/card'
import { useI18n } from '@/components/panel/i18n-provider'

const TerminalView = dynamic(
  () => import('@/components/panel/terminal-view').then((m) => m.TerminalView),
  {
    ssr: false,
    loading: () => <TerminalLoading />
  }
)

function TerminalLoading() {
  const { t } = useI18n()
  return (
    <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
      {t('terminal.loading')}
    </div>
  )
}

export default function TerminalPage() {
  const { t } = useI18n()
  return (
    <div className="flex h-[calc(100dvh-3rem)] flex-col gap-3">
      <div>
        <h1 className="text-xl font-semibold">{t('terminal.title')}</h1>
        <p className="text-sm text-muted-foreground">{t('terminal.subtitle')}</p>
      </div>
      <Card className="min-h-0 flex-1 overflow-hidden p-0">
        <TerminalView />
      </Card>
    </div>
  )
}
