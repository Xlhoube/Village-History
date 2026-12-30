import fs from 'node:fs'
import path from 'node:path'

const root = process.cwd()
const versionTsPath = path.join(root, 'src', 'version.ts')
const versionJsonPath = path.join(root, 'public', 'version.json')
const swPath = path.join(root, 'public', 'sw.js')

const versionTs = fs.readFileSync(versionTsPath, 'utf8')

const versionMatch = versionTs.match(/export\s+const\s+APP_VERSION\s*=\s*['"]([^'"]+)['"]/)
if (!versionMatch) {
  console.error('[sync-pwa-version] Não foi possível extrair APP_VERSION de src/version.ts')
  process.exit(1)
}
const version = versionMatch[1]

// Extrair array `notes: [ ... ]` de CURRENT_VERSION
const notesBlockMatch = versionTs.match(/notes\s*:\s*\[([\s\S]*?)\]/)
const notes = []
if (notesBlockMatch) {
  const stringRegex = /(['"`])((?:\\.|(?!\1).)*)\1/g
  let m
  while ((m = stringRegex.exec(notesBlockMatch[1])) !== null) {
    notes.push(m[2].replace(/\\'/g, "'").replace(/\\"/g, '"').replace(/\\n/g, '\n'))
  }
}

const nextVersionJson = JSON.stringify({ version, notes }, null, 2) + '\n'
const prevVersionJson = fs.existsSync(versionJsonPath) ? fs.readFileSync(versionJsonPath, 'utf8') : ''
if (prevVersionJson !== nextVersionJson) {
  fs.writeFileSync(versionJsonPath, nextVersionJson, 'utf8')
  console.log(`[sync-pwa-version] public/version.json sincronizado para ${version}`)
}

if (fs.existsSync(swPath)) {
  const swContent = fs.readFileSync(swPath, 'utf8')
  const cacheName = `aldeia-viva-${version}`
  const nextSw = swContent.replace(
    /const\s+CACHE\s*=\s*['"][^'"]+['"]/,
    `const CACHE = '${cacheName}'`,
  )
  if (nextSw !== swContent) {
    fs.writeFileSync(swPath, nextSw, 'utf8')
    console.log(`[sync-pwa-version] public/sw.js CACHE atualizado para ${cacheName}`)
  }
}
