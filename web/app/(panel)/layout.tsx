import { redirect } from 'next/navigation'
import { getSessionUser } from '@/lib/auth'
import { MobileNav, MobileTopBar, Sidebar } from '@/components/panel/sidebar'
import { ScopeGuard } from '@/components/panel/scope-guard'

export default async function PanelLayout({ children }: { children: React.ReactNode }) {
  const user = await getSessionUser()
  if (!user) redirect('/login')
  return (
    <div className="flex min-h-dvh">
      <Sidebar username={user.username} role={user.role} scopes={user.scopes} />
      <div className="flex min-w-0 flex-1 flex-col">
        <MobileTopBar username={user.username} role={user.role} />
        <main className="min-w-0 flex-1 p-3 pb-28 sm:p-4 sm:pb-24 md:p-6 md:pb-6">
          <ScopeGuard role={user.role} scopes={user.scopes}>
            {children}
          </ScopeGuard>
        </main>
        <MobileNav role={user.role} scopes={user.scopes} />
      </div>
    </div>
  )
}
