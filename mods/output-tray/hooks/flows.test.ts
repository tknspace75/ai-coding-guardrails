import { test, expect } from 'claude-code/testing'

// End to end through the engine: real tool.call events reach the mod, then the button and
// the panel are drawn on both surfaces (desktop and terminal). The test's own tool.call hook sits
// beneath the mod and stands in for the tool, and fs.exists, fs.stat, session.cwd and process.run
// are stubbed too, so nothing touches the disk and no real git runs.

const BAND = { component: 'AbovePrompt', props: { hasSurvey: false, isWorking: false, maxRows: 6 } } as const

test('successful writes show up; failed writes, reads and shell commands outside a git project do not', async ($, on) => {
  on('tool.call', async (_$, e) => {
    const path = String((e as any).file_path ?? '')
    if (path.endsWith('fails.md')) return { result: null, text: 'error', isError: true } as any
    return { result: {}, text: 'ok' } as any
  })
  // the app's own drawing beneath: an empty box for these components
  on('ui.render', async (b, e) => (b.ui.resolve(e) as any).Box({ children: [] }))
  // stand-in for the file system: b.md was deleted after it was made, the rest exist
  on('fs.stat', async (_b, e: any) => {
    if (/b\.md$/i.test(String(e.path ?? e))) return { deny: 'ENOENT: no such file' } as any
    return { value: { kind: 'file', size: 2048, mtimeMs: 0, isLink: false } } as any
  })
  // before each write the files do not exist yet
  on('fs.exists', async () => ({ value: false }) as any)
  // stand-in for git: the session folder is not a git project, so shell commands are not tracked
  on('session.cwd', async () => ({ value: 'C:/work/tray-test' }) as any)
  on('process.run', async () => ({ value: { exitCode: 128, stdout: '', stderr: 'not a git repository' } }) as any)

  for (const surface of ['desktop', 'terminal'] as const) {
    const empty = await $.ui.mount({ plugin: 'output-tray', surface, ...BAND } as any)
    expect(await empty.find({ text: /Files \(/ })).toBeUndefined() // nothing made yet: no button
    await empty.unmount()
  }

  await $.tool.call({ tool: 'Write', file_path: 'C:/work/tray-test/a.md', content: 'x' } as any)
  await $.tool.call({ tool: 'Edit', file_path: 'C:/work/tray-test/b.md', old_string: 'a', new_string: 'b' } as any)
  await $.tool.call({ tool: 'Edit', file_path: 'C:\\work\\tray-test\\A.md', old_string: 'x', new_string: 'y' } as any)
  await $.tool.call({ tool: 'Write', file_path: 'C:/work/tray-test/fails.md', content: 'x' } as any)
  await $.tool.call({ tool: 'Read', file_path: 'C:/work/tray-test/c.md' } as any)
  await $.tool.call({ tool: 'Bash', command: 'echo hi > C:/work/tray-test/d.md' } as any)

  for (const surface of ['desktop', 'terminal'] as const) {
    const band = await $.ui.mount({ plugin: 'output-tray', surface, ...BAND } as any)
    const button = await band.find({ key: 'output-tray-toggle' })
    expect(button, 'Files button shown').toBeDefined()
    expect(String((button as any).props.label ?? (button as any).props.text), 'two files counted').toContain('Files (2)')
    await band.unmount()

    const pane = await $.ui.mount({
      plugin: 'output-tray',
      surface,
      component: 'Pane',
      requestId: 'output-tray',
      props: { title: 'Files made in this chat', isFocused: false, bodyColumns: 60, placement: 'dock' },
    } as any)
    expect(await pane.find({ text: /a\.md/i }), 'a.md listed').toBeDefined()
    expect(await pane.find({ text: /A\.md/ }), 'shows the latest spelling (A.md)').toBeDefined() // case-sensitive
    expect(await pane.find({ text: /b\.md/ }), 'b.md listed').toBeDefined()
    expect(await pane.find({ text: /fails\.md/ }), 'failed write not listed').toBeUndefined()
    expect(await pane.find({ text: /c\.md/ }), 'read not listed').toBeUndefined()
    expect(await pane.find({ key: 'copy:0' }), 'Copy path button').toBeDefined()
    expect(await pane.find({ key: 'open:0' }), 'Open button').toBeDefined() // a.md exists: Open shown
    expect(await pane.find({ text: /missing: deleted or moved/ }), 'b.md missing').toBeDefined()
    expect(await pane.find({ text: /2\.0 KB/ }), 'size shown').toBeDefined()
    await pane.unmount()
  }
})
