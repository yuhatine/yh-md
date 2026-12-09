import type { Metadata } from 'next'
import './globals.css'

export const metadata: Metadata = {
  title: 'Yh-MD Panel',
  description: 'Web panel untuk mengatur bot Yh-MD'
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="id" className="dark">
      <body className="min-h-dvh font-sans antialiased">{children}</body>
    </html>
  )
}
