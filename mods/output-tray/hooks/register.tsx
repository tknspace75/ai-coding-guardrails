import type { BoxProps, ElementConstructor, Register, RenderElement, RenderNode } from 'claude-code'
// The mod API is an app internal, not a documented public API; it can change between versions.
// 'claude-code' (and 'claude-code/testing' in the tests) is supplied by the desktop app, and this mod
// ships no types/ or tsconfig, so it resolves and type-checks only inside the app, not in a fresh clone.

import {
  addNew,
  ago,
  baseName,
  explorerArgs,
  folderOf,
  listing,
  newPaths,
  normalize,
  parsePorcelain,
  record,
  revive,
  SHELL_TOOLS,
  sizeOf,
  tagOf,
  writtenPath,
} from './tray'
import type { Entry, Via } from './tray'

// ---- the shared toolbar ----
// This mod's buttons go in their own toolbar row at the bottom of the band, apart from any text, so the
// size the desktop app gives its buttons (it changes between updates) only changes that row. Spacing uses
// the app's own step names. Groups are Boxes keyed TB_PREFIX + a two-digit rank, sorted by key, so a mod
// that uses the same prefix joins the row in a fixed order whichever mod stacks on top.

// The button is a link chip, as in usage-band: a pressable markdown link on a filled Box, since the
// desktop's own Button is a tall box (and a tall hover shadow) a mod cannot size; a plain Button on
// the terminal. Same colors and address scheme as usage-band's.
const CHIP_BG = '#3a3a3a'
const CHIP_HOVER_BG = '#4a4a4a'
const CHIP_HREF = 'https://my-mods.invalid/'

const TOOLBAR = 'mods-toolbar'
const TB_PREFIX = 'tb-'

type Tree = RenderNode | null | undefined
// The drawn shape the toolbar search walks. RenderElement also covers engine refs, which carry no
// children, so the walk reads every node through this one view instead of narrowing the union.
type Drawn = RenderElement & { type: string; props?: { key?: unknown }; children?: RenderNode[] }
const drawn = (n: Tree): Drawn | null => (typeof n === 'object' && n !== null ? (n as Drawn) : null)

const isToolbar = (n: Tree): boolean => {
  const d = drawn(n)
  return d !== null && d.type === 'Box' && d.props?.key === TOOLBAR
}

const groupKey = (n: RenderNode) => (typeof n === 'object' && n.type === 'Box' ? String(n.props?.key ?? '') : '')

// A spacing step, sized by the app on desktop; on the terminal its cell count (xs and sm are 1 across),
// because older engines refuse step names and would drop the whole band.
// 'tight' is half a cell between chips, less space than the app's xs.
export const space = (surface: string, step: 'xs' | 'sm' | 'tight') => (surface === 'terminal' ? 1 : step === 'tight' ? 0.5 : step)

// The band's tree with `groups` added to the shared toolbar: found at the end of `below` (the last
// child, through nested columns) and rebuilt there, or made new under `below`. Newer engines
// pass `below` as an opaque { type: 'engine' } reference, so there it is always made new.
export function withToolbar(Box: ElementConstructor<BoxProps>, surface: string, below: Tree, groups: RenderElement[]): RenderElement {
  const make = (old: RenderNode[]) =>
    Box({
      key: TOOLBAR,
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'center',
      gap: space(surface, 'tight'),
      children: [...old, ...groups].sort((a, b) => groupKey(a).localeCompare(groupKey(b))),
    }) as RenderElement
  const path: Drawn[] = []
  let n: Tree = below
  let d = drawn(n)
  while (d !== null && d.type === 'Box' && !isToolbar(n) && d.children?.length) {
    path.push(d)
    n = d.children[d.children.length - 1]
    d = drawn(n)
  }
  if (d !== null && isToolbar(n)) {
    let out = make(d.children ?? [])
    for (let i = path.length - 1; i >= 0; i--) {
      const p = path[i]!
      out = { ...p, children: [...(p.children ?? []).slice(0, -1), out] } as RenderElement
    }
    return out
  }
  const bar = make([])
  return below ? (Box({ flexDirection: 'column', children: [below, bar] }) as RenderElement) : bar
}

// Output Tray. Lists every file Claude created or edited in this chat. A "Files (N)" button above
// the prompt and /tray open and close the panel; tracking keeps running while it is closed, and the
// list is saved per chat.
// Tracking, three ways (the shell and sweep parts adapted from Mark Kashef's MIT Output Tray,
// see ../LICENSE-promptadvisers):
//   - file tools (Write, Edit, MultiEdit, NotebookEdit): the path is checked before the call,
//     and counted only if the call succeeded.
//   - shell tools (Bash, PowerShell): a `git status` snapshot of the project folder before and
//     after each command; new files are tagged "shell".
//   - end-of-turn sweep: the same snapshot at turn start and end catches files nothing else
//     reported (other tools, background jobs), tagged "other".
// Gaps: shell/sweep tracking needs the session folder to be a git repo (Windows has no
// portable fallback), and git does not report git-ignored paths or files outside the folder.
// Reads which files were written; never changes or runs a file. Open only shows it in Explorer.

const PANE = 'output-tray'
const TITLE = 'Files made in this chat'
const ICON = '\u{1F4C2}'
const TOOL = 'output_tray'
const TOOL_FULL = 'mcp__output-tray__output_tray'
const HELP = [
  'Output Tray: files Claude created or edited in this chat.',
  '  /tray            open or close the panel (same as the Files button)',
  '  /tray list       list the files as text',
  "  /tray copy <n>   copy file n's full path",
  '  /tray clear      forget the list (files on disk are untouched)',
  '  /tray help       this help',
].join('\n')

let files: Entry[] = []
let savePath = ''
let saveWarned = false
let paneOpen = false // tracked from open/close events, so the button knows which way to toggle
const roots = new Map<string, string>() // folder -> git root ('' when not a git repo)
const inflight = new Set<string>() // file-tool writes in progress, so a snapshot never double-counts them
let turnBase: Map<string, string> | null = null

async function save($: any) {
  if (!savePath) return
  try {
    await $.fs.write(savePath, JSON.stringify(files))
  } catch {
    // saving failed: the list still works for this chat, it just won't survive a restart. Say so once.
    if (!saveWarned) {
      saveWarned = true
      $.ui.toast('Output Tray could not save its list; it will not survive a restart of this chat.')
    }
  }
}

async function now($: any): Promise<number> {
  try {
    return await $.clock.now()
  } catch {
    return Date.now() // never lose a file because the clock call failed; a throw would skip the whole hook
  }
}

async function changed($: any) {
  await save($)
  $.ui.invalidate('ui.render')
}

async function toggle($: any) {
  if (paneOpen) {
    await $.ui.close({ id: PANE })
    paneOpen = false
  } else {
    const opened = await $.ui.open({ id: PANE, title: TITLE })
    paneOpen = true
    if (opened && opened.isPlaced === false) $.ui.toast('Output Tray: widen the window to see the panel.')
  }
}

async function sessionFolder($: any): Promise<string> {
  try {
    return String(await $.session.cwd())
  } catch {
    return ''
  }
}

// New and untracked files under the session folder, as git reports them. null when it cannot be
// taken cheaply (not a git repo, git missing or slow, output cut short): then nothing is guessed.
async function snapshot($: any, folder: string): Promise<Map<string, string> | null> {
  if (!folder) return null
  try {
    let root = roots.get(folder)
    if (root === undefined) {
      const r = await $.process.run(['git', '-C', folder, 'rev-parse', '--show-toplevel'], { cwd: folder, timeoutMs: 5000 })
      root = r.exitCode === 0 ? String(r.stdout).trim() : ''
      roots.set(folder, root)
    }
    if (!root) return null
    const r = await $.process.run(
      // --no-optional-locks: a plain status refreshes the index under a lock, which could make another
      // session's (or Claude's own) git commit fail with 'index.lock exists'. This never takes the lock.
      ['git', '--no-optional-locks', '-C', folder, 'status', '--porcelain=v1', '-z', '--untracked-files=all', '--', '.'],
      { cwd: folder, timeoutMs: 8000 },
    )
    if (r.exitCode !== 0 || r.isStdoutTruncated) return null
    return parsePorcelain(String(r.stdout), root)
  } catch {
    return null
  }
}

async function addFound($: any, before: Map<string, string> | null, after: Map<string, string> | null, via: Via, agent: boolean) {
  if (!before || !after) return
  const found = newPaths(before, after, new Set(files.map(entry => entry.key)), inflight)
  if (found.length === 0) return
  files = addNew(files, found, await now($), via, agent)
  await changed($)
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    try {
      const home = (await $.env.get('USERPROFILE')) || (await $.env.get('HOME')) || ''
      const id = String(await $.session.id()).replace(/[^A-Za-z0-9_-]/g, '')
      if (home && id) savePath = `${home}/.claude/mods-data/output-tray/${id}.json`
      if (savePath && (await $.fs.exists(savePath))) files = revive(JSON.parse(String(await $.fs.read(savePath))))
    } catch {
      files = [] // a missing or broken save file: start this chat's list fresh
    }
    try {
      // a reload keeps a pane that was up; pick its state back up from the engine's record
      paneOpen = (await $.ui.panes()).some((pane: { id: string }) => pane.id === PANE)
    } catch {
      paneOpen = false
    }
    try {
      await $.command.register({
        name: 'tray',
        description: 'Output Tray: files Claude made in this chat (/tray, /tray list, /tray copy <n>, /tray clear)',
        argumentHint: '[list|copy <n>|clear|help]',
      })
    } catch {
      // registered by an earlier load
    }
    try {
      await $.tool.register({
        name: TOOL,
        description:
          'Show the user their Output Tray (a panel listing the files created or edited in this chat, newest first, ' +
          'with buttons the USER presses to copy a path or show the file in Explorer), or list those files as text. ' +
          "Use when the user asks to see the files you made, the outputs or the deliverables. action 'show' opens the " +
          "panel; 'list' returns the list. This tool cannot open or run files.",
        inputSchema: {
          type: 'object',
          properties: {
            action: { type: 'string', enum: ['show', 'list'], description: 'show: open the panel. list: return the files as text.' },
          },
          required: ['action'],
        },
      })
    } catch {
      // registered by an earlier load
    }
    return next(e)
  })

  on('command.run', { command: 'tray' }, async ($, e) => {
    const [verbRaw = '', nRaw = ''] = String(e.args || '').trim().split(/\s+/)
    const verb = verbRaw.toLowerCase()
    if (verb === 'help' || verb === '?') return { text: HELP }
    if (verb === 'list' || verb === 'ls') return { text: listing(files, await now($)) }
    if (verb === 'clear') {
      const count = files.length
      files = []
      await changed($)
      return { text: `Output Tray cleared (${count} forgotten; files on disk untouched).` }
    }
    if (verb === 'copy') {
      const n = Number.parseInt(nRaw, 10)
      const entry = Number.isFinite(n) ? files[n - 1] : undefined
      if (!entry) return { text: `No file ${nRaw || '(none given)'} in the tray (it has ${files.length}). Try /tray list.` }
      const copied = await $.ui.copy({ text: entry.path })
      return { text: copied.isCopied ? `Copied: ${entry.path}` : `Could not copy. Path: ${entry.path}` }
    }
    if (verb !== '' && verb !== 'show') return { text: `Unknown /tray option "${verbRaw}".\n${HELP}` }
    await toggle($)
    return {}
  })

  // ---- tracking ----------------------------------------------------------------------------

  on('tool.call', async ($, e, next) => {
    const call = e as any
    const agent = call.agentId != null
    const path = writtenPath(call)
    if (path) {
      let existed = true
      try {
        existed = await $.fs.exists(path)
      } catch {
        existed = true // unknown: call it edited rather than claim Claude created it
      }
      const key = normalize(path)
      if (!existed) inflight.add(key)
      let result: any
      try {
        result = await next(e)
      } finally {
        inflight.delete(key)
      }
      if (!result || result.deny || result.isError) return result // failed or refused writes are not listed
      files = record(files, path, existed, await now($), 'tool', agent)
      await changed($)
      return result
    }

    if (SHELL_TOOLS.has(String(call.tool))) {
      const folder = await sessionFolder($)
      const before = await snapshot($, folder)
      const result: any = await next(e)
      if (!before || !result || result.deny !== undefined) return result
      try {
        await addFound($, before, await snapshot($, folder), 'shell', agent)
      } catch {
        // the tray is a convenience; never fail the tool over it
      }
      return result
    }

    if (String(call.tool) === TOOL_FULL) {
      const action = String(call.action ?? 'show').toLowerCase()
      if (action === 'list') return { result: listing(files, await now($)) }
      if (action !== 'show') return { result: `Unknown action "${action}". Use "show" or "list".` }
      if (!paneOpen) await toggle($)
      return {
        result:
          `Output Tray is open with ${files.length} file${files.length === 1 ? '' : 's'}. ` +
          'The user copies paths or shows files with its buttons; this tool cannot open files.',
      }
    }

    return next(e)
  })

  on('turn.start', async ($, e, next) => {
    if ((e as any).agentId == null) {
      try {
        turnBase = await snapshot($, await sessionFolder($))
      } catch {
        turnBase = null
      }
    }
    return next(e)
  })

  on('turn.complete', async ($, e, next) => {
    const result = await next(e)
    if ((e as any).agentId != null || !turnBase) return result
    const base = turnBase
    turnBase = null
    try {
      await addFound($, base, await snapshot($, await sessionFolder($)), 'other', false)
    } catch {
      // ignore: the next turn's sweep starts fresh
    }
    return result
  })

  // ---- drawing --------------------------------------------------------------------------------

  on('ui.close', async ($, e, next) => {
    if (e.id === PANE) paneOpen = false // closed by the user's own close mark or key, or an unload
    return next(e)
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    const below = await next(e)
    if (e.props?.hasSurvey || files.length === 0) return below
    const { Box, Button, Markdown } = $.ui.resolve(e)
    const label = `${ICON} Files (${files.length})`
    const href = `${CHIP_HREF}output-tray-toggle`
    // The button joins the shared toolbar row at the bottom of the band, last in it. Newer engines draw
    // other mods' output themselves, so the row's final position relative to another mod's bar is up to the engine.
    const group = (
      <Box key={`${TB_PREFIX}90-files`} flexDirection="row" flexWrap="wrap" alignItems="center" gap={space(e.surface, 'tight')}>
        <Box key="output-tray-toggle-chip" backgroundColor={CHIP_BG} paddingX="xs" hover={{ backgroundColor: CHIP_HOVER_BG }}>
          {e.surface === 'terminal' ? (
            <Button key="output-tray-toggle" plain label={label} onPress={() => toggle($)} />
          ) : (
            <Markdown key="output-tray-toggle" text={`[${label}](${href})`} pressableLinks={[href]} onLinkPress={() => toggle($)} />
          )}
        </Box>
      </Box>
    ) as RenderElement
    return withToolbar(Box, e.surface, below, [group])
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Text, Button } = $.ui.resolve(e)
    if (files.length === 0) {
      return <Text dimColor>No files yet. Files Claude makes with Write, Edit, notebooks or shell commands show up here.</Text>
    }
    const room = Math.max(1, Math.floor(((e.viewport?.rows ?? 30) - 2) / 3))
    const shown = files.slice(0, room)
    const stamp = await now($)
    const stats = await Promise.all(
      shown.map(async file => {
        try {
          return await $.fs.stat(file.path)
        } catch {
          return null // deleted or moved since
        }
      }),
    )
    return (
      <Box flexDirection="column">
        {shown.map((file, i) => {
          const st = stats[i]
          return (
            <Box key={`row:${i}`} flexDirection="column">
              <Text bold strikethrough={!st}>
                {baseName(file.path)}{' '}
                <Text color={file.kind === 'new' ? 'green' : 'yellow'}>{tagOf(file)}</Text>
                <Text dimColor>{st ? `  ${sizeOf(st.size)}  ${ago(stamp - file.lastAt)}` : '  missing: deleted or moved'}</Text>
                {file.edits > 1 ? <Text dimColor>{`  x${file.edits}`}</Text> : null}
              </Text>
              <Text dimColor>{folderOf(file.path)}</Text>
              <Box>
                <Button
                  key={`copy:${i}`}
                  label="Copy path"
                  onPress={async press => {
                    const r = await $.ui.copy({ text: file.path, surface: press.surface })
                    $.ui.toast(r.isCopied ? 'Path copied.' : 'Could not copy the path.')
                  }}
                />
                {st ? (
                  <Button
                    key={`open:${i}`}
                    label="Open"
                    onPress={async () => {
                      try {
                        await $.process.run(explorerArgs(file.path), { timeoutMs: 10000 })
                      } catch {
                        $.ui.toast('Could not open the folder here. Use Copy path instead.')
                      }
                    }}
                  />
                ) : null}
              </Box>
            </Box>
          )
        })}
        {files.length > room ? <Text dimColor>{`+ ${files.length - room} more: /tray list`}</Text> : null}
      </Box>
    )
  })
}
