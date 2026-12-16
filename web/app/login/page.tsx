import { redirect } from 'next/navigation'
import { getSessionUser } from '@/lib/auth'
import { LoginForm } from '@/components/panel/login-form'
import { LocaleSwitcher } from '@/components/panel/i18n-provider'

export const metadata = { title: 'Login' }

export default async function LoginPage() {
  if (await getSessionUser()) redirect('/')
  return (
    <main className="relative flex min-h-dvh items-center justify-center p-6">
      <div className="absolute top-4 right-4">
        <LocaleSwitcher />
      </div>
      <LoginForm />
    </main>
  )
}
