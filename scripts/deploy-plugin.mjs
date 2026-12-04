import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { resolveNpmCli } from '../lib/npm-cli.js'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const targetDir = resolve(process.env.AGY_HYPERFRAMES_PLUGIN_DIR || join(homedir(), '.gemini', 'config', 'plugins', 'agy-hyperframes'))

const requiredOutputs = [
  join(root, 'lib/index.js'),
  join(root, 'web/index.html'),
  join(root, 'web/workbench.js'),
]
for (const file of requiredOutputs) {
  if (!existsSync(file)) {
    throw new Error(`Missing build output: ${file}. Run "npm run build" first.`)
  }
}

const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
const runtimePkg = {
  name: pkg.name,
  version: pkg.version,
  description: pkg.description,
  type: 'module',
  main: 'lib/index.js',
  dependencies: pkg.dependencies,
  engines: pkg.engines,
  license: pkg.license,
}

const stageDir = `${targetDir}.staging-${process.pid}`
rmSync(stageDir, { recursive: true, force: true })
mkdirSync(stageDir, { recursive: true })

try {
  for (const file of ['plugin.json', 'mcp_config.json', 'README.md', 'LICENSE']) {
    if (existsSync(join(root, file))) {
      cpSync(join(root, file), join(stageDir, file))
    }
  }
  writeFileSync(join(stageDir, 'package.json'), JSON.stringify(runtimePkg, null, 2) + '\n', 'utf8')

  for (const dir of ['assets', 'lib', 'mcp', 'sidecars', 'skills']) {
    cpSync(join(root, dir), join(stageDir, dir), { recursive: true })
  }

  mkdirSync(join(stageDir, 'web'), { recursive: true })
  cpSync(join(root, 'web/index.html'), join(stageDir, 'web/index.html'))
  cpSync(join(root, 'web/workbench.js'), join(stageDir, 'web/workbench.js'))

  // Copy production node_modules (fflate, proper-lockfile, yaml and transitive deps)
  // or run npm install --omit=dev inside staging if root node_modules lacks them.
  const prodLock = join(root, 'node_modules')
  if (existsSync(prodLock)) {
    execFileSync(process.execPath, [resolveNpmCli(), 'install', '--omit=dev', '--ignore-scripts', '--no-audit', '--no-fund', '--offline'], {
      cwd: stageDir,
      stdio: 'pipe',
    })
  }

  mkdirSync(targetDir, { recursive: true })
  for (const entry of ['plugin.json', 'mcp_config.json', 'README.md', 'LICENSE', 'package.json', 'assets', 'lib', 'mcp', 'sidecars', 'web']) {
    const src = join(stageDir, entry)
    if (existsSync(src)) {
      cpSync(src, join(targetDir, entry), { recursive: true, force: true })
    }
  }
  const legacyIcon = join(targetDir, 'assets', 'plugin-icon.webp')
  if (existsSync(legacyIcon)) {
    rmSync(legacyIcon, { force: true })
  }
  const targetAssets = join(targetDir, 'assets')
  if (existsSync(targetAssets)) {
    for (const stale of ['screenshots', 'cover-whale-girl.png', 'plugin-icon.prompt.txt', 'plugin-icon.source.json']) {
      rmSync(join(targetAssets, stale), { recursive: true, force: true })
    }
  }
  if (!existsSync(join(targetDir, 'skills'))) {
    cpSync(join(stageDir, 'skills'), join(targetDir, 'skills'), { recursive: true, force: true })
  } else {
    cpSync(join(stageDir, 'skills'), join(targetDir, 'skills'), { recursive: true, force: true })
  }
  if (existsSync(join(stageDir, 'node_modules'))) {
    cpSync(join(stageDir, 'node_modules'), join(targetDir, 'node_modules'), { recursive: true, force: true })
  }
  console.log(`Deployed agy-hyperframes to: ${targetDir}`)
} finally {
  rmSync(stageDir, { recursive: true, force: true })
}
