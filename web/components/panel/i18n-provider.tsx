'use client'

import { createContext, useCallback, useContext } from 'react'
import { DEFAULT_LOCALE, LOCALE_COOKIE, LOCALE_LABELS, LOCALES, translate, type Locale } from '@/lib/i18n'

interface I18nValue {
  locale: Locale
  t: (key: string, vars?: Record<string, string | number>) => string
}

const I18nContext = createContext<I18nValue>({
  locale: DEFAULT_LOCALE,
  t: (key) => key
})

export function I18nProvider({ locale, children }: { locale: Locale; children: React.ReactNode }) {
  const t = useCallback(
    (key: string, vars?: Record<string, string | number>) => translate(locale, key, vars),
    [locale]
  )
  return <I18nContext.Provider value={{ locale, t }}>{children}</I18nContext.Provider>
}

export function useI18n(): I18nValue {
  return useContext(I18nContext)
}

/** Simpan locale di cookie lalu muat ulang agar teks server ikut berubah. */
export function setLocaleCookie(locale: Locale): void {
  document.cookie = `${LOCALE_COOKIE}=${locale}; path=/; max-age=${60 * 60 * 24 * 365}; samesite=lax`
  location.reload()
}

/** Pemilih bahasa ringkas (native select agar tidak bergantung komponen UI). */
export function LocaleSwitcher({ className = '' }: { className?: string }) {
  const { locale } = useI18n()
  return (
    <select
      aria-label="Language"
      value={locale}
      onChange={(e) => setLocaleCookie(e.target.value as Locale)}
      className={`h-8 rounded-md border border-input bg-background px-2 text-xs text-muted-foreground ${className}`}
    >
      {LOCALES.map((code) => (
        <option key={code} value={code}>
          {LOCALE_LABELS[code]}
        </option>
      ))}
    </select>
  )
}
