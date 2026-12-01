import type { NextConfig } from 'next'

const config: NextConfig = {
  transpilePackages: ['@musync/core'],
  reactStrictMode: true,
}

export default config
