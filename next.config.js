/** @type {import('next').NextConfig} */
const nextConfig = {
  eslint: {
    ignoreDuringBuilds: true,
  },
  images: { unoptimized: true },
  async headers() {
    const privateHeaders = [
      { key: 'Cache-Control', value: 'private, no-store, max-age=0, must-revalidate' },
      { key: 'Pragma', value: 'no-cache' },
    ];
    return [
      ...['/espace/:path*', '/admin/:path*', '/moderation/:path*', '/onboarding/:path*', '/auth/callback', '/api/:path*']
        .map((source) => ({ source, headers: privateHeaders })),
    ];
  },
};

module.exports = nextConfig;
