import type { NextConfig } from 'next'

const config: NextConfig = {
  transpilePackages: ['@earshare/core'],
  reactStrictMode: true,
}

export default config
