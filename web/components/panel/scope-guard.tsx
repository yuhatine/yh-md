'use client'

import { usePathname } from 'next/navigation'
import { ShieldAlert } from 'lucide-react'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { canAccess, scopeForPath } from '@/lib/scopes'
import { useI18n } from '@/components/panel/i18n-provider'

/** Tampilkan "akses ditolak" kalau sub-user membuka halaman di luar scope-nya. */
export function ScopeGuard({
  role,
  scopes,
  children
}: {
  role: 'owner' | 'sub'
  scopes: string[]
  children: React.ReactNode
}) {
  const pathname = usePathname()
  const { t } = useI18n()
  const scope = scopeForPath(pathname)
  if (!canAccess(role, scopes, scope)) {
    return (
      <Card className="mx-auto mt-12 max-w-md">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <ShieldAlert className="size-4 text-destructive" /> {t('guard.title')}
          </CardTitle>
          <CardDescription>
            {t('guard.description')} <span className="font-mono">{scope}</span>
          </CardDescription>
        </CardHeader>
        <CardContent />
      </Card>
    )
  }
  return <>{children}</>
}
