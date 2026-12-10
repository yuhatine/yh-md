import { redirect } from 'next/navigation'
import { getSessionUser } from '@/lib/auth'
import { LoginForm } from '@/components/panel/login-form'

export const metadata = { title: 'Login' }

export default async function LoginPage() {
  if (await getSessionUser()) redirect('/')
  return (
    <main className="flex min-h-dvh items-center justify-center p-6">
      <LoginForm />
    </main>
  )
}
