import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, join, resolve } from 'node:path'

/**
 * Resolve the shared plugin data directory used by both the Sidecar UI process
 * and the MCP Server process. Sidecars receive ANTIGRAVITY_EXECUTABLE_DATA_DIR
 * (under sidecar_data/...) while MCP servers receive PLUGIN_DATA (under plugin_data/...),
 * so both must resolve to the same shared plugin_data root by default.
 */
export function resolveDataDir(): string {
  const override = process.env.AGY_HYPERFRAMES_DATA_DIR?.trim()
  if (override) return resolve(override)
  const pluginData = process.env.PLUGIN_DATA?.trim()
  if (pluginData && !/[\\/]sidecar_data(?:[\\/]|$)/i.test(pluginData)) {
    return resolve(pluginData)
  }
  return join(homedir(), '.gemini', 'antigravity', 'plugin_data', 'agy-hyperframes')
}

export function bridgeFilePath(dataDir = resolveDataDir()): string {
  return join(resolve(dataDir), 'sidecar-bridge.json')
}

export function prefsFilePath(dataDir = resolveDataDir()): string {
  return join(resolve(dataDir), 'ui-prefs.json')
}

/**
 * Extra user-level binary directories that may contain ffmpeg/ffprobe installed
 * after Antigravity launched without a full host restart.
 */
export function extraBinDirs(): string[] {
  const dirs = [join(homedir(), '.local', 'bin')]
  if (process.platform === 'darwin') {
    dirs.push('/opt/homebrew/bin', '/usr/local/bin')
  } else if (process.platform !== 'win32') {
    dirs.push('/usr/local/bin')
  }
  return dirs.filter((dir, index, arr) => arr.indexOf(dir) === index && existsSync(dir))
}

export function mergePathEnv(currentPath: string | undefined, extraDirs = extraBinDirs()): string {
  const sep = process.platform === 'win32' ? ';' : ':'
  const existing = (currentPath || '').split(sep).map(s => s.trim()).filter(Boolean)
  const seen = new Set(existing.map(p => (process.platform === 'win32' ? p.toLowerCase() : p)))
  const appended: string[] = []
  for (const dir of extraDirs) {
    const key = process.platform === 'win32' ? dir.toLowerCase() : dir
    if (!seen.has(key)) {
      seen.add(key)
      appended.push(dir)
    }
  }
  return [...existing, ...appended].join(sep)
}

export function findExecutableInPath(name: string, envPath = mergePathEnv(process.env.PATH)): string | null {
  const sep = process.platform === 'win32' ? ';' : ':'
  const exts = process.platform === 'win32'
    ? (process.env.PATHEXT || '.EXE;.CMD;.BAT').split(';').filter(Boolean)
    : ['']
  const hasExt = process.platform === 'win32' && /\.[a-z0-9]+$/i.test(name)
  for (const rawDir of envPath.split(sep)) {
    const dir = rawDir.replace(/^"|"$/g, '').trim()
    if (!dir) continue
    if (hasExt || process.platform !== 'win32') {
      const candidate = join(dir, name)
      if (existsSync(candidate)) return candidate
    } else {
      for (const ext of exts) {
        const candidate = join(dir, `${basename(name)}${ext.toLowerCase()}`)
        if (existsSync(candidate)) return candidate
        const upper = join(dir, `${basename(name)}${ext.toUpperCase()}`)
        if (existsSync(upper)) return upper
      }
    }
  }
  return null
}
