// Output Tray: the pure bookkeeping, kept apart from the hooks so it can be tested.
// parsePorcelain and the new-file diff are adapted from Mark Kashef's MIT Output Tray
// (promptadvisers/claude-mods-starter-kit @36f76db, see ../LICENSE-promptadvisers).

export type Kind = 'new' | 'edited'
// How the file was seen: a file tool (Write/Edit/...), a shell command's before/after
// snapshot, or the end-of-turn sweep that catches anything else (other tools, background jobs).
export type Via = 'tool' | 'shell' | 'other'

export type Entry = {
  path: string // as written, for display, Copy path and Open
  key: string // normalized, for de-duplication
  kind: Kind // 'new' if this chat created the file
  edits: number // successful writes to this path seen in this chat
  lastAt: number // ms, for newest-first ordering
  via?: Via // missing on lists saved before 0.2.0: treated as 'tool'
  agent?: boolean // a helper agent made it
}

// Tools that create or change a file, and the argument holding its path.
const PATH_ARG: Record<string, string> = {
  Write: 'file_path',
  Edit: 'file_path',
  MultiEdit: 'file_path',
  NotebookEdit: 'notebook_path',
}

// Shell tools whose commands can create files Claude never names.
export const SHELL_TOOLS = new Set(['Bash', 'PowerShell'])

export const MAX_ENTRIES = 300

// The file a tool call writes, or null when the call does not write a file.
export function writtenPath(e: { tool?: unknown } & Record<string, unknown>): string | null {
  const name = String(e.tool ?? '')
  // Own keys only: a tool named 'constructor' or 'toString' must not reach Object.prototype.
  const arg = Object.prototype.hasOwnProperty.call(PATH_ARG, name) ? PATH_ARG[name] : undefined
  if (!arg) return null
  const value = e[arg]
  return typeof value === 'string' && value.trim() ? value.trim() : null
}

// One path, one row: Windows paths are case-insensitive and take either slash.
export function normalize(path: string): string {
  return path.replace(/\\/g, '/').replace(/\/+/g, '/').replace(/\/$/, '').toLowerCase()
}

// Adds one successful write seen by a file tool. A file keeps 'new' if this chat created it.
export function record(
  list: readonly Entry[],
  path: string,
  existedBefore: boolean,
  at: number,
  via: Via = 'tool',
  agent = false,
): Entry[] {
  const key = normalize(path)
  const prior = list.find(entry => entry.key === key)
  const entry: Entry = prior
    ? { ...prior, path, edits: prior.edits + 1, lastAt: at, agent: prior.agent || agent }
    : { path, key, kind: existedBefore ? 'edited' : 'new', edits: 1, lastAt: at, via, agent }
  return [entry, ...list.filter(other => other.key !== key)].slice(0, MAX_ENTRIES)
}

// Adds files a snapshot found newly created. Paths already listed are skipped (never
// double-counted, never bumped), so a Write the sweep also sees is counted once.
export function addNew(list: readonly Entry[], paths: readonly string[], at: number, via: Via, agent = false): Entry[] {
  const known = new Set(list.map(entry => entry.key))
  const fresh: Entry[] = []
  for (const path of paths) {
    const key = normalize(path)
    if (known.has(key)) continue
    known.add(key)
    fresh.push({ path, key, kind: 'new', edits: 1, lastAt: at, via, agent })
  }
  return [...fresh.reverse(), ...list].slice(0, MAX_ENTRIES)
}

// `git status --porcelain=v1 -z` output -> Map of normalized key -> absolute path for files git
// reports as untracked (??) or newly added (A). Renames and copies carry a second path to skip.
export function parsePorcelain(stdout: string, root: string): Map<string, string> {
  const out = new Map<string, string>()
  const base = root.trim().replace(/\\/g, '/').replace(/\/$/, '')
  const parts = stdout.split('\0')
  for (let i = 0; i < parts.length; i++) {
    const entry = parts[i] ?? ''
    if (entry.length < 4) continue
    const xy = entry.slice(0, 2)
    const rel = entry.slice(3)
    if (xy[0] === 'R' || xy[0] === 'C') i += 1 // the original path follows
    if (xy === '??' || xy[0] === 'A') {
      const abs = `${base}/${rel}`
      out.set(normalize(abs), abs)
    }
  }
  return out
}

// Paths in `after` that were not in `before`, not a file-tool write in flight, not already
// listed, and not OS clutter. Sorted for a stable order.
export function newPaths(
  before: ReadonlyMap<string, string>,
  after: ReadonlyMap<string, string>,
  known: ReadonlySet<string>,
  inflight: ReadonlySet<string>,
): string[] {
  const out: string[] = []
  for (const [key, abs] of after) {
    if (before.has(key) || inflight.has(key) || known.has(key)) continue
    if (/(^|\/)(\.ds_store|thumbs\.db|desktop\.ini)$/.test(key)) continue
    out.push(abs)
  }
  return out.sort()
}

// Accepts only well-formed rows from a saved file; anything else is dropped.
export function revive(raw: unknown): Entry[] {
  if (!Array.isArray(raw)) return []
  return raw
    .filter(
      (row): row is Entry =>
        !!row &&
        typeof row.path === 'string' &&
        typeof row.key === 'string' &&
        (row.kind === 'new' || row.kind === 'edited') &&
        typeof row.edits === 'number' &&
        typeof row.lastAt === 'number',
    )
    .slice(0, MAX_ENTRIES)
}

export function tagOf(entry: Entry): string {
  const how = entry.via === 'shell' ? 'shell' : entry.via === 'other' ? 'other' : ''
  return [entry.kind, how, entry.agent ? 'agent' : ''].filter(Boolean).join(' · ')
}

export function sizeOf(n: number): string {
  if (!Number.isFinite(n)) return '?'
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(n < 10240 ? 1 : 0)} KB`
  return `${(n / 1024 / 1024).toFixed(1)} MB`
}

export function ago(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000))
  if (s < 10) return 'just now'
  if (s < 60) return `${s}s ago`
  const m = Math.round(s / 60)
  if (m < 60) return `${m}m ago`
  const h = Math.round(m / 60)
  if (h < 48) return `${h}h ago`
  return `${Math.round(h / 24)}d ago`
}

export function listing(list: readonly Entry[], now: number): string {
  if (list.length === 0) return 'Output Tray: no files created or edited in this chat yet.'
  const lines = [`Output Tray: ${list.length} file${list.length === 1 ? '' : 's'} (newest first)`]
  list.forEach((entry, i) => lines.push(`${String(i + 1).padStart(2)}. ${entry.path}  [${tagOf(entry)}]  ${ago(now - entry.lastAt)}`))
  lines.push('Copy one with /tray copy <n>.')
  return lines.join('\n')
}

export function baseName(path: string): string {
  const parts = path.replace(/\\/g, '/').split('/')
  return parts[parts.length - 1] || path
}

export function folderOf(path: string): string {
  const flat = path.replace(/\\/g, '/')
  const cut = flat.lastIndexOf('/')
  return cut > 0 ? flat.slice(0, cut) : flat
}

// Windows Explorer wants backslashes in /select. Explorer only SHOWS the file; it never runs it.
export function explorerArgs(path: string): string[] {
  return ['explorer.exe', '/select,' + path.replace(/\//g, '\\')]
}
