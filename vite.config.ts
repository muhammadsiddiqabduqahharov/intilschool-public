import tailwindcss from '@tailwindcss/vite'
import netlify from '@netlify/vite-plugin'
import react from '@vitejs/plugin-react'
import { fileURLToPath } from 'node:url'
import { defineConfig, loadEnv, type Plugin } from 'vite'

// Dev only: netlify.toml's CSP forbids inline scripts and blob workers, but the
// Vite dev server needs both (React Fast Refresh preamble, HMR). Without this a
// reload randomly left a blank page. Production still ships the strict policy.
function relaxDevContentSecurityPolicy(): Plugin {
  const relax = (value: unknown) => String(value)
    .replace(/script-src 'self'/, "script-src 'self' 'unsafe-inline'")
    .replace(/worker-src 'none'/, "worker-src 'self' blob:")
  return {
    name: 'intilschool-dev-csp',
    apply: 'serve',
    enforce: 'pre',
    configureServer(server) {
      server.middlewares.use((_request, response, next) => {
        const setHeader = response.setHeader.bind(response)
        response.setHeader = (name, value) => setHeader(name, /^content-security-policy$/i.test(name) ? relax(value) : value)
        next()
      })
    },
  }
}

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  const localEnv = loadEnv(mode, process.cwd(), '')
  // Tests run with their own settings, never the real server's secrets from .env.
  if (!process.env.VITEST) {
    process.env.MFA_ENCRYPTION_KEY ??= localEnv.MFA_ENCRYPTION_KEY
    process.env.SETUP_KEY ??= localEnv.SETUP_KEY
    process.env.URL ??= localEnv.URL
  }

  return {
    base: '/',
    plugins: [
      relaxDevContentSecurityPolicy(),
      netlify({ edgeFunctions: { enabled: false }, images: { enabled: false } }),
      react(),
      tailwindcss(),
    ],
    resolve: {
      alias: {
        '@': fileURLToPath(new URL('./src', import.meta.url)),
      },
    },
    build: {
      rolldownOptions: {
        output: {
          codeSplitting: {
            groups: [
              {
                name: 'icons',
                test: /node_modules[\\/]lucide-react/,
                minShareCount: 2,
              },
            ],
          },
        },
      },
    },
    server: {
      port: 8001,
      allowedHosts: true,
      host: true,
    },
    test: {
      // Every database test starts its own embedded PostgreSQL, and those share one
      // temporary directory: two at the same time corrupt each other's data.
      fileParallelism: false,
    },
  }
})
