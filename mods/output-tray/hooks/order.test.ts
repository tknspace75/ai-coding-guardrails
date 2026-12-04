import { test, expect } from 'claude-code/testing'
// The mod API and this test harness are app internals, not a documented public API; they can change between
// versions.

// In this mod's own column, the Files button comes after whatever another mod (the usage bar) drew.
// Where the columns sit on the band is the engine's call.
test('Files button is drawn after the bar beneath it', async ($, on) => {
  on('tool.call', async () => ({ result: {}, text: 'ok' }) as any)
  on('ui.render', async (b, e) => {
    const { Text } = b.ui.resolve(e) as any
    return Text({ key: 'usage-bar', children: 'usage bar stand-in' })
  })
  // stand-in for the file system, so the mod's existence check never touches the disk
  on('fs.exists', async () => ({ value: false }) as any)
  await $.tool.call({ tool: 'Write', file_path: 'C:/work/x/a.md', content: 'x' } as any)
  for (const surface of ['desktop', 'terminal'] as const) {
    const band = await $.ui.mount({
      plugin: 'output-tray',
      surface,
      component: 'AbovePrompt',
      props: { hasSurvey: false, isWorking: false, maxRows: 6 },
    } as any)
    // The button sits in the shared toolbar row, last in this mod's own column. Newer
    // engines hand what the mod beneath drew back as an opaque { type: 'engine' } reference
    // and draw it themselves, so the test checks only what this mod controls: in its own column, that
    // reference comes first and the toolbar row last.
    const root: any = await (band as any).find({})
    const walk = (n: any, out: any[] = []): any[] => {
      if (n && typeof n === 'object') {
        out.push(n)
        for (const c of n.children ?? []) walk(c, out)
      }
      return out
    }
    const column = walk(root).find(n => (n.children ?? []).some((c: any) => c?.props?.key === 'mods-toolbar'))
    expect(column, `the mod's own column on ${surface}`).toBeDefined()
    expect(column.children.length, `two pieces on ${surface}`).toBe(2)
    expect(column.children[0].props?.key, `what is beneath comes first on ${surface}`).not.toBe('mods-toolbar')
    const toolbar = column.children[1]
    expect(toolbar.props?.key, `toolbar last on ${surface}`).toBe('mods-toolbar')
    const group = toolbar.children[0]
    // 90 is this group's two-digit rank in the shared toolbar (groups sort by key), so Files sits last.
    expect(group.props?.key).toBe('tb-90-files')
    const chipBox = group.children[0]
    expect(chipBox.props?.backgroundColor, `a filled chip on ${surface}`).toBeDefined()
    expect(chipBox.children[0].props?.key, `button in the toolbar on ${surface}`).toBe('output-tray-toggle')
    // Desktop: a pressable link (the app's Button is a tall box); terminal: a plain Button.
    expect(chipBox.children[0].type, `chip content on ${surface}`).toBe(surface === 'desktop' ? 'Markdown' : 'Button')
    await band.unmount()
  }
})
