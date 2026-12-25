const securityHeaders = [
  {
    // Scripts are left out: Next.js inlines its bootstrap, which needs a nonce per request.
    key: "Content-Security-Policy",
    value: "object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'",
  },
  { key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
];

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
  output: "standalone",
  // @obsidian/* workspace packages ship TypeScript source; let Next transpile them.
  transpilePackages: ["@obsidian/core", "@obsidian/db"],
  serverExternalPackages: ["@node-rs/argon2", "postgres"],
  eslint: {
    ignoreDuringBuilds: true,
  },
  webpack: (config) => {
    // The workspace packages and our lib use NodeNext-style ".js" specifiers
    // that actually point at ".ts" source. Teach webpack to resolve them.
    config.resolve.extensionAlias = {
      ".js": [".ts", ".tsx", ".js"],
      ".mjs": [".mts", ".mjs"],
    };
    return config;
  },
};

export default nextConfig;
