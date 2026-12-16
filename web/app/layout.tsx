import type { Metadata } from 'next'
import { cookies } from 'next/headers'
import { I18nProvider } from '@/components/panel/i18n-provider'
import { DEFAULT_LOCALE, LOCALE_COOKIE, normalizeLocale } from '@/lib/i18n'
import './globals.css'

export const metadata: Metadata = {
  title: 'Yh-MD Panel',
  description: 'Web panel untuk mengatur bot Yh-MD'
}

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const store = await cookies()
  const locale = normalizeLocale(store.get(LOCALE_COOKIE)?.value ?? DEFAULT_LOCALE)
  return (
    <html lang={locale} className="dark">
      <body className="min-h-dvh font-sans antialiased">
        <I18nProvider locale={locale}>{children}</I18nProvider>
      </body>
    </html>
  )
}
