/** @type {import('next').NextConfig} */
const nextConfig = {
  // Next 16's dev server writes a managed block into AGENTS.md on every run.
  // One half of it tells any agent reading the repo to follow instructions that
  // Next itself prints during a build. We decide what this project's agents are
  // told, and this repo is public, so both are off. Setting them false makes
  // Next REMOVE the block rather than just stop adding it.
  agentRules: false,
  experimental: { agentUpgrade: false },
  images: {
    formats: ['image/avif', 'image/webp'],
  },
  async redirects() {
    return [
      // Newsletter merged into the blog (single Brains & Gains hub).
      { source: '/newsletter', destination: '/blog', permanent: true },
    ]
  },
}

module.exports = nextConfig
