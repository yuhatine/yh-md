import type { NextConfig } from 'next'

const nextConfig: NextConfig = {
  // panel dijalankan dari subdirektori repo; jangan ikut menelusuri seluruh repo
  outputFileTracingRoot: process.cwd()
}

export default nextConfig
