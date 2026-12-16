'use client'

import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import {
  Bot,
  FolderTree,
  LayoutDashboard,
  LogOut,
  ScrollText,
  Send,
  Settings,
  ShieldCheck,
  SquareTerminal,
  UserCog
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { canAccess, type Scope } from '@/lib/scopes'
import { cn } from '@/lib/utils'
import { LocaleSwitcher, useI18n } from '@/components/panel/i18n-provider'

const NAV: { href: string; label: string; short: string; icon: typeof Bot; scope: Scope }[] = [
  { href: '/', label: 'nav.dashboard', short: 'nav.dashboard', icon: LayoutDashboard, scope: 'dashboard' },
  { href: '/files', label: 'nav.files', short: 'nav.short.files', icon: FolderTree, scope: 'files' },
  { href: '/terminal', label: 'nav.terminal', short: 'nav.terminal', icon: SquareTerminal, scope: 'terminal' },
  { href: '/logs', label: 'nav.logs', short: 'nav.short.logs', icon: ScrollText, scope: 'logs' },
  { href: '/message', label: 'nav.message', short: 'nav.short.message', icon: Send, scope: 'message' },
  { href: '/admin', label: 'nav.admin', short: 'nav.admin', icon: ShieldCheck, scope: 'admin' },
  { href: '/users', label: 'nav.users', short: 'nav.users', icon: UserCog, scope: 'users' },
  { href: '/settings', label: 'nav.settings', short: 'nav.short.settings', icon: Settings, scope: 'settings' }
]

function useLogout() {
  const router = useRouter()
  return async function logout() {
    await fetch('/api/auth/logout', { method: 'POST' })
    router.replace('/login')
    router.refresh()
  }
}

function useNav(role: 'owner' | 'sub', scopes: string[]) {
  const pathname = usePathname()
  return NAV.filter((item) => canAccess(role, scopes, item.scope)).map((item) => ({
    ...item,
    active: item.href === '/' ? pathname === '/' : pathname.startsWith(item.href)
  }))
}

/** Sidebar tetap untuk layar md ke atas. */
export function Sidebar({
  username,
  role,
  scopes
}: {
  username: string
  role: 'owner' | 'sub'
  scopes: string[]
}) {
  const items = useNav(role, scopes)
  const logout = useLogout()
  const { t } = useI18n()

  return (
    <aside className="sticky top-0 hidden h-dvh w-16 shrink-0 flex-col border-r bg-card/40 md:flex lg:w-56">
      <div className="flex h-14 items-center justify-center gap-2 border-b px-3 lg:justify-start lg:px-4">
        <Bot className="size-5 shrink-0 text-emerald-400" />
        <div className="hidden min-w-0 lg:block">
          <p className="truncate text-sm font-semibold">Yh-MD Panel</p>
          <p className="truncate text-[11px] text-muted-foreground">
            @{username} · {t(role === 'owner' ? 'role.owner' : 'role.sub')}
          </p>
        </div>
      </div>
      <nav className="flex-1 space-y-1 overflow-y-auto p-2">
        {items.map(({ href, label, icon: Icon, active }) => (
          <Link
            key={href}
            href={href}
            title={t(label)}
            className={cn(
              'flex items-center justify-center gap-2 rounded-md px-3 py-2 text-sm text-muted-foreground transition-colors hover:bg-accent hover:text-foreground lg:justify-start',
              active && 'bg-accent font-medium text-foreground'
            )}
          >
            <Icon className="size-4 shrink-0" />
            <span className="hidden lg:inline">{t(label)}</span>
          </Link>
        ))}
      </nav>
      <div className="space-y-2 border-t p-2">
        <div className="hidden lg:block">
          <LocaleSwitcher className="w-full" />
        </div>
        <Button
          variant="ghost"
          size="sm"
          className="w-full justify-center gap-2 text-muted-foreground lg:justify-start"
          onClick={logout}
        >
          <LogOut className="size-4" />
          <span className="hidden lg:inline">{t('sidebar.logout')}</span>
        </Button>
      </div>
    </aside>
  )
}

/** Bar atas ringkas untuk HP: brand, user, dan tombol keluar. */
export function MobileTopBar({
  username,
  role
}: {
  username: string
  role: 'owner' | 'sub'
}) {
  const logout = useLogout()
  const { t } = useI18n()
  return (
    <header className="sticky top-0 z-30 flex h-14 items-center gap-2 border-b bg-background/85 px-3 backdrop-blur md:hidden">
      <Bot className="size-5 shrink-0 text-emerald-400" />
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-semibold">Yh-MD Panel</p>
        <p className="truncate text-[11px] text-muted-foreground">
          @{username} · {t(role === 'owner' ? 'role.owner' : 'role.sub')}
        </p>
      </div>
      <LocaleSwitcher className="shrink-0" />
      <Button variant="ghost" size="icon" aria-label={t('sidebar.logout')} onClick={logout}>
        <LogOut className="size-4" />
      </Button>
    </header>
  )
}

/** Navigasi bawah untuk HP (bukan sidebar yang memakan lebar layar). */
export function MobileNav({ role, scopes }: { role: 'owner' | 'sub'; scopes: string[] }) {
  const items = useNav(role, scopes)
  const { t } = useI18n()
  return (
    <nav className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-4 border-t bg-card/95 px-1 pb-[env(safe-area-inset-bottom)] backdrop-blur sm:flex sm:h-16 sm:items-stretch sm:gap-0.5 md:hidden">
      {items.map(({ href, short, icon: Icon, active }) => (
        <Link
          key={href}
          href={href}
          aria-label={t(short)}
          className={cn(
            'flex min-w-0 flex-col items-center justify-center gap-0.5 rounded-md px-1 py-2 text-[10px] leading-none text-muted-foreground transition-colors sm:min-w-16 sm:flex-1 sm:gap-1 sm:px-1.5 sm:py-1',
            active ? 'bg-accent font-medium text-foreground' : 'hover:bg-accent/60 hover:text-foreground'
          )}
        >
          <Icon className="size-5 shrink-0" />
          <span className="max-w-full truncate">{short}</span>
        </Link>
      ))}
    </nav>
  )
}
