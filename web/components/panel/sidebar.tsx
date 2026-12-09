'use client'

import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import { Bot, FolderTree, LayoutDashboard, LogOut, Settings, SquareTerminal } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

const NAV = [
  { href: '/', label: 'Dashboard', icon: LayoutDashboard },
  { href: '/files', label: 'File Browser', icon: FolderTree },
  { href: '/terminal', label: 'Terminal', icon: SquareTerminal },
  { href: '/settings', label: 'Pengaturan', icon: Settings }
] as const

export function Sidebar({ username }: { username: string }) {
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
          <p className="truncate text-[11px] text-muted-foreground">@{username}</p>
        </div>
      </div>
      <nav className="flex-1 space-y-1 overflow-y-auto p-2">
        {NAV.map(({ href, label, icon: Icon }) => {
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
