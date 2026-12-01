import type { Metadata, Viewport } from 'next'
import { Inter, Space_Grotesk } from 'next/font/google'
import './globals.css'

const inter = Inter({ subsets: ['latin'], variable: '--font-inter' })
const grotesk = Space_Grotesk({ subsets: ['latin'], weight: ['500', '600', '700'], variable: '--font-space-grotesk' })

export const metadata: Metadata = {
  title: 'Musync — every phone, one sound system',
  description: 'Play the same song on every device in the room, perfectly in sync. No app to install.',
}

export const viewport: Viewport = { themeColor: '#0D0E16', width: 'device-width', initialScale: 1 }

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${inter.variable} ${grotesk.variable}`}>
      <body className="min-h-dvh">{children}</body>
    </html>
  )
}
