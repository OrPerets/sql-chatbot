import { createRequire } from 'module';
import path from 'path';
import { fileURLToPath } from 'url';
const require = createRequire(import.meta.url);
const webpack = require('webpack');
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const isProduction = process.env.NODE_ENV === 'production';

/** @type {import('next').NextConfig} */
const nextConfig = {
  outputFileTracingIncludes: {
    "/api/responses/messages": ["./lib/sql-fixture-worker.cjs", "./node_modules/sql.js/dist/sql-asm.js"],
    "/api/homework/*/preflight": ["./lib/sql-fixture-worker.cjs", "./node_modules/sql.js/dist/sql-asm.js"],
    "/api/grading/*": ["./lib/sql-fixture-worker.cjs", "./node_modules/sql.js/dist/sql-asm.js"],
  },
  outputFileTracingRoot: __dirname,
  allowedDevOrigins: ['localhost', '127.0.0.1', '10.0.0.8'],
  // Security headers for production
  async headers() {
    const headers = [
      {
        source: '/(.*)',
        headers: [
          {
            key: 'X-Frame-Options',
            value: 'DENY',
          },
          {
            key: 'X-Content-Type-Options',
            value: 'nosniff',
          },
          {
            key: 'Referrer-Policy',
            value: 'origin-when-cross-origin',
          },
          {
            key: 'Permissions-Policy',
            value: 'camera=(), microphone=(), geolocation=()',
          },
        ],
      },
      // PDF viewer in interactive-learning iframe: allow same-origin framing only
      {
        source: '/api/learning/pdfs/(.*)',
        headers: [
          { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
        ],
      },
      // Static 3D/audio assets - long-term cache
      {
        source: '/:all*(gltf|glb|ktx2|basis|wasm|mp3|opus)',
        headers: [
          { key: 'Cache-Control', value: 'public, max-age=31536000, immutable' },
          { key: 'Access-Control-Allow-Origin', value: '*' }
        ],
      },
      // HTML pages - always revalidate to get fresh bundles
      {
        source: '/:path*',
        has: [
          { type: 'header', key: 'accept', value: '(.*text/html.*)' }
        ],
        headers: [
          { key: 'Cache-Control', value: 'no-cache, must-revalidate' }
        ],
      },
    ];

    if (isProduction) {
      headers.push({
        source: '/_next/static/:path*',
        headers: [
          { key: 'Cache-Control', value: 'public, max-age=31536000, immutable' }
        ],
      });
    }

    return headers;
  },
  // Reduce bundle size
  experimental: {},
  // Next.js 16: moved out of experimental
  serverExternalPackages: ['pdfkit', 'exceljs'],
  // Next.js 16 defaults to Turbopack for build; keep explicit to avoid mixed-config error
  turbopack: {
    root: __dirname,
  },
  // Image optimization
  images: {
    remotePatterns: [
      { protocol: 'http', hostname: 'localhost' },
      { protocol: 'http', hostname: '127.0.0.1' },
      { protocol: 'http', hostname: '10.0.0.8' },
      { protocol: 'https', hostname: 'localhost' },
      { protocol: 'https', hostname: '127.0.0.1' },
      { protocol: 'https', hostname: '10.0.0.8' },
    ],
    formats: ['image/webp', 'image/avif'],
  },
  typescript: {
    // Temporary compatibility for Next.js 16 route-handler signature migration.
    ignoreBuildErrors: true,
  },
  // API route body size limit moved to route handlers in app directory
  
  // Webpack configuration
  webpack: (config, { isServer }) => {
    // Suppress critical dependency warnings for talkinghead.mjs dynamic imports
    config.module = {
      ...config.module,
      exprContextCritical: false,
    };
    
    // Ignore react-native modules which alasql tries to import but aren't needed
    // This applies to both server and client builds
    config.plugins = config.plugins || [];
    config.plugins.push(
      new webpack.IgnorePlugin({
        resourceRegExp: /^(react-native|react-native-fs|react-native-fetch-blob)$/,
      })
    );
    
    // Use in-memory alasql build (alasql.js) instead of Node/RN fs build (alasql.fs.js)
    // to avoid pulling in react-native-fs and react-native-fetch-blob in Next.js
    const alasqlBase = path.resolve(__dirname, 'node_modules/alasql/dist/alasql.js');
    config.resolve.alias = {
      ...(config.resolve.alias || {}),
      alasql: alasqlBase,
      ...(!isServer && { 'exceljs$': require.resolve('exceljs/dist/exceljs.min.js') }),
      'react-native': false,
      'react-native-fs': false,
      'react-native-fetch-blob': false,
    };
    
    // Handle sql.js and alasql for server-side execution
    if (isServer) {
      // Externalize pdfkit so it can access its font files from node_modules at runtime
      if (!config.externals) {
        config.externals = [];
      }
      if (Array.isArray(config.externals)) {
        config.externals.push('pdfkit');
      }
      
      config.resolve.fallback = {
        ...config.resolve.fallback,
        fs: false,
        path: false,
        crypto: false,
      };
    }
    
    return config;
  },
};

export default nextConfig;
