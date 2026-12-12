import { createHash } from 'node:crypto'
import { readdir, readFile, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'

const root = fileURLToPath(new URL('..', import.meta.url))
const digest = data => createHash('sha256').update(data).digest('hex')
const entries = {}
async function walk(path) {
  for (const entry of (await readdir(join(root, path), { withFileTypes: true })).sort((a,b) => a.name.localeCompare(b.name))) {
    const name = `${path}/${entry.name}`
    if (entry.isDirectory()) await walk(name)
    else if (entry.isFile()) entries[name] = digest(await readFile(join(root,name)))
    else throw new Error(`Unexpected source link: ${name}`)
  }
}
for (const path of ['netlify','src','shared','server','scripts','deploy','public','dist','build/server']) await walk(path)
for (const path of ['package.json','package-lock.json','netlify.toml','index.html','vite.config.ts','tsconfig.json','tsconfig.app.json','tsconfig.node.json','tsconfig.functions.json']) entries[path] = digest(await readFile(join(root,path)))
const source = Object.fromEntries(Object.entries(entries).filter(([p]) => !p.startsWith('dist/') && !p.startsWith('build/')).sort(([a],[b]) => a.localeCompare(b)))
const sourceSha256 = digest(JSON.stringify(source))
if (process.argv[2] === '--verify') {
  const saved = JSON.parse(await readFile(join(root,'release.json'),'utf8'))
  if (saved.sourceSha256 !== sourceSha256 || JSON.stringify(saved.files) !== JSON.stringify(entries)) throw new Error('Release contents differ from manifest')
  console.log(`Verified release ${saved.releaseId} (${sourceSha256})`)
} else {
  const releaseId = process.argv[2], archiveSha256 = process.argv[3]
  if (!/^[a-z0-9][a-z0-9._-]{2,80}$/.test(releaseId ?? '') || !/^[a-f0-9]{64}$/.test(archiveSha256 ?? '')) throw new Error('Usage: release-manifest.mjs RELEASE_ID ARCHIVE_SHA256')
  await writeFile(join(root,'release.json'), JSON.stringify({ releaseId, sourceType:'server-snapshot', sourceSha256, archiveSha256, builtAt:new Date().toISOString(), node:process.version, files:entries },null,2)+'\n')
  console.log(`Created release ${releaseId} (${sourceSha256})`)
}
