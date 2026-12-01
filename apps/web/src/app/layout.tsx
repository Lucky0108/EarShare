import type { Metadata, Viewport } from 'next'
import '@fontsource-variable/inter'
import '@fontsource-variable/space-grotesk'
import './globals.css'

export const metadata: Metadata = {
  title: 'EarShare — every phone, one sound system',
  description: 'Play the same song on every device in the room, perfectly in sync. No app to install.',
}

export const viewport: Viewport = { themeColor: '#0D0E16', width: 'device-width', initialScale: 1 }

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-dvh">{children}</body>
    </html>
  )
}
