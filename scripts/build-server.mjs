// Bundles the API (written for Netlify Functions) into one ES module that the
// self-hosted Linux server runs. npm packages stay external and load from node_modules.
import { build } from 'esbuild'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))

await build({
  entryPoints: [`${root}netlify/functions/api.ts`],
  outfile: `${root}build/server/api.mjs`,
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  packages: 'external',
  sourcemap: true,
  legalComments: 'none',
  logLevel: 'warning',
})
console.log('API bundle: build/server/api.mjs')
