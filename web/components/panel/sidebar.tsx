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

const NAV: { href: string; label: string; icon: typeof Bot; scope: Scope }[] = [
  { href: '/', label: 'Dashboard', icon: LayoutDashboard, scope: 'dashboard' },
  { href: '/files', label: 'File Browser', icon: FolderTree, scope: 'files' },
  { href: '/terminal', label: 'Terminal', icon: SquareTerminal, scope: 'terminal' },
  { href: '/logs', label: 'Log Command', icon: ScrollText, scope: 'logs' },
  { href: '/message', label: 'Kirim Pesan', icon: Send, scope: 'message' },
  { href: '/admin', label: 'Admin Control', icon: ShieldCheck, scope: 'admin' },
  { href: '/users', label: 'Sub-user', icon: UserCog, scope: 'users' },
  { href: '/settings', label: 'Pengaturan', icon: Settings, scope: 'settings' }
]

export function Sidebar({
  username,
  role,
  scopes
}: {
  username: string
  role: 'owner' | 'sub'
  scopes: string[]
}) {
  const pathname = usePathname()
  const router = useRouter()

  async function logout() {
    await fetch('/api/auth/logout', { method: 'POST' })
    router.replace('/login')
    router.refresh()
  }

  return (
    <aside className="sticky top-0 flex h-dvh w-16 shrink-0 flex-col border-r bg-card/40 md:w-56">
      <div className="flex h-14 items-center gap-2 border-b px-3 md:px-4">
        <Bot className="size-5 shrink-0 text-emerald-400" />
        <div className="hidden min-w-0 md:block">
          <p className="truncate text-sm font-semibold">Yh-MD Panel</p>
          <p className="truncate text-[11px] text-muted-foreground">
            @{username} · {role === 'owner' ? 'owner' : 'sub-user'}
          </p>
        </div>
      </div>
      <nav className="flex-1 space-y-1 overflow-y-auto p-2">
        {NAV.filter((item) => canAccess(role, scopes, item.scope)).map(({ href, label, icon: Icon }) => {
          const active = href === '/' ? pathname === '/' : pathname.startsWith(href)
          return (
            <Link
              key={href}
              href={href}
              className={cn(
                'flex items-center gap-2 rounded-md px-3 py-2 text-sm text-muted-foreground transition-colors hover:bg-accent hover:text-foreground',
                active && 'bg-accent font-medium text-foreground'
              )}
            >
              <Icon className="size-4 shrink-0" />
              <span className="hidden md:inline">{label}</span>
            </Link>
          )
        })}
      </nav>
      <div className="border-t p-2">
        <Button
          variant="ghost"
          size="sm"
          className="w-full justify-start gap-2 text-muted-foreground"
          onClick={logout}
        >
          <LogOut className="size-4" />
          <span className="hidden md:inline">Keluar</span>
        </Button>
      </div>
    </aside>
  )
}
