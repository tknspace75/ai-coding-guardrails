import { test, expect } from 'claude-code/testing'

import { isHeadlessRefusal } from './register'

// Every control is pressable (a Button on the terminal, a link chip on desktop), and each sits beside its segment rather
// than in a toolbar row under the numbers.

declare const setTimeout: (fn: (...args: unknown[]) => void, ms: number) => unknown
const settle = () => new Promise(res => setTimeout(res, 50))
const at = (h: number, m: number) => new Date(2030, 0, 15, h, m).getTime()

const setup = (on: any, clock: { now: number }, sent: string[], compacts: number[], onSent: () => void = () => {}, render?: (b: any, e: any) => any) => {
  on('clock.now', async () => ({ value: clock.now }) as any)
  on('clock.after', (_b: any, _e: any) => new Promise(() => {}) as any)
  on('session.usage', async () => ({ value: { rateLimits: [], context: { percent: 30, tokens: 300000 }, cost: { usd: 1 } } }) as any)
  on('session.model', async () => ({ value: 'claude-opus-5-5' }) as any)
  on('ui.render', async (b: any, e: any) => (render ? render(b, e) : (b.ui.resolve(e) as any).Box({ children: [] })))
  on('ui.toast', async () => ({ value: undefined }) as any)
  on('turn.complete', async () => ({ text: '' }) as any)
  on('prompt.submit', async (_b: any, e: any) => {
    sent.push(e.text)
    onSent()
    return { text: e.text } as any
  })
  on('command.run', async (_b: any, e: any) => {
    sent.push(`/${e.command}${e.args ? ` ${e.args}` : ''}`)
    onSent()
    return { text: '' } as any
  })
  on('session.compact', async (_b: any, e: any) => {
    compacts.push(clock.now)
    return { skip: 'test' } as any
  })
}

const reply = ($: any) =>
  $.turn.complete({ turnId: 't1', answer: 'ok', durationMs: 1000, isAborted: false, reason: 'answer', usage: { input_tokens: 1, output_tokens: 1, cache_read_input_tokens: 0, cache_creation_input_tokens: 0, model: 'claude-opus-5-5' } })

const mount = ($: any, isWorking = false, surface = 'terminal') =>
  $.ui.mount({ plugin: 'usage-band', surface, component: 'AbovePrompt', props: { hasSurvey: false, isWorking, maxRows: 6 } } as any)

// Buttons stay right beside their segment (Wrap up, Compact, Handoff beside context;
// keep-warm beside the cache time), each glued to it. Every button is a chip on a filled Box:
// a pressable link on desktop (some desktop builds draw their own buttons as tall boxes a mod cannot
// size), a plain Button (text height) on the terminal.
const walk = (n: any, out: any[] = []): any[] => {
  if (n && typeof n === 'object') {
    out.push(n)
    for (const c of n.children ?? []) walk(c, out)
  }
  return out
}
const buttonsIn = (n: any) => walk(n).filter(x => x.type === 'Button').map(x => x.props.key)

test('buttons sit beside their segments as chips; no empty toolbar row', async ($, on) => {
  const clock = { now: at(12, 10) }, sent: string[] = [], compacts: number[] = []
  setup(on, clock, sent, compacts)
  await reply($)
  clock.now = at(12, 30)
  const band: any = await mount($)
  const root: any = await band.find({})
  const all = walk(root)
  const ctx = all.find(n => n.props?.key === 'g-ctx')
  expect(ctx, 'context glued to its buttons').toBeDefined()
  expect(walk(ctx).some(n => n.type === 'Text' && JSON.stringify(n).includes('context')), 'context text in the block').toBe(true)
  expect(buttonsIn(ctx)).toEqual(['wrap-up', 'compact', 'handoff'])
  const cache = all.find(n => n.props?.key === 'g-cache')
  expect(buttonsIn(cache)).toEqual(['warm-add', 'warm-forever'])
  expect(all.find(n => n.props?.key === 'mods-toolbar'), 'no toolbar row with nothing in it').toBeUndefined()
  for (const key of ['wrap-up', 'compact', 'handoff', 'warm-add', 'warm-forever']) {
    const b: any = await band.find({ key })
    expect(b?.props?.plain, `${key} is drawn at text height`).toBe(true)
    const chipBox = all.find(n => n.props?.key === `${key}-chip`)
    expect(chipBox?.props?.backgroundColor, `${key} sits on a filled chip`).toBeDefined()
  }
  await band.unmount()
})

test('desktop: chips sit half a cell apart (less space than the app\'s xs)', async ($, on) => {
  const clock = { now: at(12, 10) }, sent: string[] = [], compacts: number[] = []
  setup(on, clock, sent, compacts)
  await reply($)
  clock.now = at(12, 30)
  const band: any = await mount($, false, 'desktop')
  const boxes = walk(await band.find({})).filter(n => n.type === 'Box' && n.props?.gap !== undefined)
  expect(boxes.length, 'chip groups set a gap').toBeGreaterThan(1)
  for (const b of boxes) expect(b.props.gap, 'tight spacing').toBe(0.5)
  await band.unmount()
})

test('a toolbar drawn beneath (output-tray) is kept once and intact, not stacked', async ($, on) => {
  const clock = { now: at(12, 10) }, sent: string[] = [], compacts: number[] = []
  // A stand-in for output-tray beneath: its own toolbar with the Files group.
  setup(on, clock, sent, compacts, () => {}, (b: any, e: any) => {
    const { Box, Button } = b.ui.resolve(e) as any
    return Box({ key: 'mods-toolbar', flexDirection: 'row', children: [
      Box({ key: 'tb-90-files', children: [Button({ key: 'files', label: 'Files (2)', onPress: () => {} })] }),
    ] })
  })
  await reply($)
  clock.now = at(12, 30)
  const band: any = await mount($)
  const root: any = await band.find({})
  const toolbars = walk(root).filter(n => n.props?.key === 'mods-toolbar')
  expect(toolbars.length, 'one toolbar').toBe(1)
  const order = walk(toolbars[0]).filter(n => n.type === 'Button').map(n => n.props.key)
  expect(order, 'the Files group beneath is untouched').toEqual(['files'])
  await band.unmount()
})

test('desktop: each chip is a pressable link, and a press runs its action', async ($, on) => {
  const clock = { now: at(12, 10) }, sent: string[] = [], compacts: number[] = []
  setup(on, clock, sent, compacts)
  await reply($)
  clock.now = at(12, 30)
  const band: any = await mount($, false, 'desktop')
  const all = walk(await band.find({}))
  for (const key of ['wrap-up', 'compact', 'handoff', 'warm-add', 'warm-forever']) {
    const link = all.find(n => n.type === 'Markdown' && n.props?.key === key)
    expect(link, `${key} is a link chip`).toBeDefined()
    expect(all.some(n => n.type === 'Button'), 'no app Button on desktop').toBe(false)
  }
  await band.press({ key: 'handoff', link: { href: 'https://my-mods.invalid/handoff' } })
  await settle()
  expect(sent.length).toBe(1)
  expect(sent[0]).toContain('session-handoff skill')
  await band.unmount()
})

test('Handoff sends the handoff request as the user; Compact compacts, but not mid-turn', async ($, on) => {
  const clock = { now: at(12, 10) }, sent: string[] = [], compacts: number[] = []
  setup(on, clock, sent, compacts)
  await reply($)
  clock.now = at(12, 30)
  const band: any = await mount($)
  await band.press({ key: 'handoff' })
  await settle()
  expect(sent.length).toBe(1)
  expect(sent[0]).toContain('session-handoff skill')
  await band.press({ key: 'compact' })
  await settle()
  expect(compacts.length).toBe(1)
  await band.unmount()
  const busy: any = await mount($, true)
  await busy.press({ key: 'compact' })
  await settle()
  expect(compacts.length, 'no compaction while Claude is working').toBe(1)
  await busy.unmount()
})

// In the desktop app the direct call fails with a headless-session refusal, so the button runs
// /compact as a command instead. The test kit cannot make the engine reject a call, so the refusal
// check is tested on its own. The refusal text matches text the Claude Code app inserts; it can change
// between versions.

test('the desktop refusal is recognised, other failures are not', () => {
  expect(isHeadlessRefusal('compact: not available in a headless (-p / SDK) session')).toBe(true)
  expect(isHeadlessRefusal('compact: not available in a headless session')).toBe(true)
  expect(isHeadlessRefusal('compact refused (-p / SDK)')).toBe(true)
  expect(isHeadlessRefusal('compact rejected: a turn is running')).toBe(false)
  expect(isHeadlessRefusal('')).toBe(false)
})

test('Wrap up sends the safe, this-session-only wrap-up as the user, never mid-turn', async ($, on) => {
  const clock = { now: at(12, 10) }, sent: string[] = [], compacts: number[] = []
  setup(on, clock, sent, compacts)
  await reply($)
  const busy: any = await mount($, true)
  await busy.press({ key: 'wrap-up' })
  await settle()
  expect(sent.length, 'nothing mid-turn').toBe(0)
  await busy.unmount()
  const band: any = await mount($)
  await band.press({ key: 'wrap-up' })
  await settle()
  expect(sent.length).toBe(1)
  expect(sent[0]).toContain('wrap-up skill')
  expect(sent[0]).toContain("update memory with this session's work")
  expect(sent[0]).toContain("commit and push this session's files")
  expect(sent[0]).toContain("safe-commit rules")
  expect(sent[0]).not.toContain('master')
  expect(sent[0]!.length, 'stays short: the safe rules live in the skill').toBeLessThan(350)
  await band.unmount()
})
