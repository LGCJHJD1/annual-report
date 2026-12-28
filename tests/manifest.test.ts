import {readFile, readdir} from 'node:fs/promises'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {readPluginArchive} from '@bilimusic/plugin-tools/core'
import {beforeAll, describe, expect, it} from 'vitest'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'

const projectRoot = fileURLToPath(new URL('..', import.meta.url))
const archiveDirectory = fileURLToPath(new URL('../dist/plugin/production', import.meta.url))

beforeAll(async () => {
  // Vitest sets NODE_ENV=test. Build in a separate process so JSX debug
  // metadata and component filenames cannot replace the production output.
  const vite = fileURLToPath(new URL('../node_modules/vite/bin/vite.js', import.meta.url))
  await promisify(execFile)(process.execPath, [vite, 'build', '--mode', 'production'], {
    cwd: projectRoot,
    env: {...process.env, NODE_ENV: 'production'}
  })
}, 120_000)

describe('plugin package', () => {
  it('builds one archive that passes the shared validator', async () => {
    const archives = (await readdir(archiveDirectory)).filter(file => file.endsWith('.bmplugin'))
    expect(archives).toHaveLength(1)
    const name = archives.at(0) ?? ''
    const bytes = new Uint8Array(await readFile(join(archiveDirectory, name)))
    const archive = readPluginArchive(bytes)
    expect(archive.manifest.format).toBe('bmplugin/1')
    expect(archive.files.has('manifest.json')).toBe(true)
  })
})
