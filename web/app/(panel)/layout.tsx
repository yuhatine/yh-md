import { redirect } from 'next/navigation'
import { getSession } from '@/lib/auth'
import { Sidebar } from '@/components/panel/sidebar'

export default async function PanelLayout({ children }: { children: React.ReactNode }) {
  const user = await getSession()
  if (!user) redirect('/login')
  return (
    <div className="flex min-h-dvh">
      <Sidebar username={user} />
      <main className="min-w-0 flex-1 p-4 md:p-6">{children}</main>
    </div>
  )
}
