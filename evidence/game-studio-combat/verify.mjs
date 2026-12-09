import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const [playwrightModule, url, evidenceDir] = process.argv.slice(2)
process.argv.splice(2, Infinity,
  ...(playwrightModule ? ['--playwright-module', resolve(playwrightModule)] : []),
  ...(url ? ['--url', url] : []),
  ...(evidenceDir ? ['--evidence-dir', resolve(evidenceDir)] : []))
const fixture = new URL('../../packages/skill/skill-game-studio/assets/game-studio-combat/examples/threejs-combat/', import.meta.url)
process.chdir(fileURLToPath(fixture))
await import(new URL('verify-threejs.mjs', fixture).href)
