import { test, expect } from 'claude-code/testing'

import { addNew, newPaths, normalize, parsePorcelain } from './tray'

// Shell tracking: a stand-in for `git` answers the before/after snapshots, so a file made by a
// shell command appears in the tray tagged "shell", and nothing is double-counted.

test('porcelain parsing: untracked and added files only, renames skip their old path', () => {
  const out = '?? new.md\0A  added.ts\0 M changed.ts\0R  renamed.ts\0old-name.ts\0?? dir/deep.txt\0'
  const map = parsePorcelain(out, 'C:/code')
  expect([...map.values()].sort()).toEqual(['C:/code/added.ts', 'C:/code/dir/deep.txt', 'C:/code/new.md'])
})

test('new-file diff skips files seen before, in flight, already listed, or OS clutter', () => {
  const before = parsePorcelain('?? old.md\0', 'C:/work')
  const after = parsePorcelain('?? old.md\0?? fresh.md\0?? listed.md\0?? writing.md\0?? Thumbs.db\0', 'C:/work')
  const found = newPaths(before, after, new Set([normalize('C:/work/listed.md')]), new Set([normalize('C:/work/writing.md')]))
  expect(found).toEqual(['C:/work/fresh.md'])
})

test('addNew never double-counts or bumps a listed file', () => {
  const once = addNew([], ['C:/work/a.md'], 1, 'shell')
  const twice = addNew(once, ['c:\\WORK\\A.md', 'C:/work/b.md'], 2, 'other')
  expect(twice.length).toBe(2)
  expect(twice.find(x => x.path === 'C:/work/a.md')!.edits).toBe(1)
  expect(twice.find(x => x.path === 'C:/work/a.md')!.via).toBe('shell')
})

test('a file made by a shell command shows in the tray, tagged shell', async ($, on) => {
  let made = false
  on('session.cwd', async () => ({ value: 'C:/code' }) as any)
  on('process.run', async (_b, e: any) => {
    const argv: string[] = e.argv ?? e
    if (argv.includes('rev-parse')) return { value: { exitCode: 0, stdout: 'C:/code\n', stderr: '' } } as any
    if (argv.includes('status')) return { value: { exitCode: 0, stdout: made ? '?? built/report.csv\0' : '', stderr: '' } } as any
    return { value: { exitCode: 1, stdout: '', stderr: '' } } as any
  })
  on('tool.call', async () => {
    made = true // the shell command creates built/report.csv
    return { result: {}, text: 'ok' } as any
  })
  on('ui.render', async (b, e) => (b.ui.resolve(e) as any).Box({ children: [] }))

  await $.tool.call({ tool: 'Bash', command: 'python make_report.py' } as any)

  const band = await $.ui.mount({
    plugin: 'output-tray',
    surface: 'desktop',
    component: 'AbovePrompt',
    props: { hasSurvey: false, isWorking: false, maxRows: 6 },
  } as any)
  const button = await band.find({ key: 'output-tray-toggle' })
  expect(button, 'button after a shell-made file').toBeDefined()
  expect(String((button as any).props.label ?? (button as any).props.text)).toContain('Files (1)')
  await band.unmount()

  // the same command again makes nothing new: still one file
  await $.tool.call({ tool: 'Bash', command: 'python make_report.py' } as any)
  const again = await $.ui.mount({
    plugin: 'output-tray',
    surface: 'desktop',
    component: 'AbovePrompt',
    props: { hasSurvey: false, isWorking: false, maxRows: 6 },
  } as any)
  const again2 = (await again.find({ key: 'output-tray-toggle' })) as any
  expect(String(again2.props.label ?? again2.props.text)).toContain('Files (1)')
  await again.unmount()
})
