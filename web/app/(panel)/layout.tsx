import { redirect } from 'next/navigation'
import { getSessionUser } from '@/lib/auth'
import { Sidebar } from '@/components/panel/sidebar'
import { ScopeGuard } from '@/components/panel/scope-guard'

export default async function PanelLayout({ children }: { children: React.ReactNode }) {
  const user = await getSessionUser()
  if (!user) redirect('/login')
  return (
    <div className="flex min-h-dvh">
      <Sidebar username={user.username} role={user.role} scopes={user.scopes} />
      <main className="min-w-0 flex-1 p-4 md:p-6">
        <ScopeGuard role={user.role} scopes={user.scopes}>
          {children}
        </ScopeGuard>
      </main>
    </div>
  )
}
