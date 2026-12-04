import { test, expect } from 'claude-code/testing'

// The test runtime has setTimeout; the mod's type environment (no DOM, no Node) does not declare it.
declare const setTimeout: (fn: (...args: unknown[]) => void, ms: number) => unknown

// Keep warm, worked example: at 5:30 the cache has 40 minutes left (cold 6:10).
// Each press adds an hour to "warm until", max 4; pings go out 10 minutes before each cold time.
// Keep warm is opt-in: nothing is sent until the user presses it. Each ping is one small model request,
// billed like any other. It stops on Stop, a compaction or
// a ping that finds the cache gone, and "Until I stop" also ends after 24 hours with no message.

const at = (h: number, m: number) => new Date(2030, 0, 15, h, m).getTime()
const WARM = { input_tokens: 5, output_tokens: 2, cache_read_input_tokens: 300000, cache_creation_input_tokens: 40 }
const GONE = { input_tokens: 5, output_tokens: 2, cache_read_input_tokens: 0, cache_creation_input_tokens: 300000 }

const setup = (on: any, clock: { now: number }, timers: { ms: number; fire: () => void }[], forks: number[], usage = WARM) => {
  on('clock.now', async () => ({ value: clock.now }) as any)
  // A held timer: it fires only when the test calls fire(), so time moves only when the test says so.
  on('clock.after', (_b: any, e: any) => new Promise(res => { timers.push({ ms: e.ms, fire: () => res({ value: undefined } as any) }) }) as any)
  on('model.fork', async () => {
    forks.push(clock.now)
    return { value: { isAnswered: true, text: 'warm', usage } } as any
  })
  on('session.usage', async () => ({ value: { rateLimits: [], context: { percent: 30, tokens: 300000 }, cost: { usd: 1 } } }) as any)
  on('session.model', async () => ({ value: 'test-model' }) as any)
  on('ui.render', async (b: any, e: any) => (b.ui.resolve(e) as any).Box({ children: [] }))
  on('ui.toast', async () => ({ value: undefined }) as any)
  on('turn.complete', async () => ({ text: '' }) as any)
  on('prompt.submit', async (_b: any, e: any) => ({ text: e.text }) as any)
  on('session.compact', async (_b: any, e: any) => ({ messages: e.messages }) as any)
}

const reply = ($: any) =>
  $.turn.complete({ turnId: 't1', answer: 'ok', durationMs: 1000, isAborted: false, reason: 'answer', usage: { input_tokens: 1, output_tokens: 1, cache_read_input_tokens: 0, cache_creation_input_tokens: 0, model: 'test-model' } })

const mount = ($: any) => $.ui.mount({ plugin: 'usage-band', surface: 'terminal', component: 'AbovePrompt', props: { hasSurvey: false, isWorking: false, maxRows: 6 } } as any)
const text = async (band: any) => (await band.find({})).text as string
const settle = () => new Promise(res => setTimeout(res, 50))
// Fire the newest timer at a given clock time.
const fireAt = async (clock: { now: number }, timers: { fire: () => void }[], t: number) => {
  clock.now = t
  timers[timers.length - 1]!.fire()
  await settle()
}
const releaseAll = async (timers: { fire: () => void }[]) => {
  for (const t of timers) t.fire()
  await settle()
}

test("worked example: 4 presses show 7:10, 8:10, 9:10, 10:10, then the button goes away", async ($, on) => {
  const clock = { now: at(17, 10) }, timers: any[] = [], forks: number[] = []
  setup(on, clock, timers, forks)
  await reply($)
  clock.now = at(17, 30)
  const band: any = await mount($)
  expect(await text(band)).toContain('cache ~40m left (cold 6:10 PM)')
  const expected = [['7:10 PM', '2 pings'], ['8:10 PM', '3 pings'], ['9:10 PM', '4 pings'], ['10:10 PM', '5 pings']]
  for (let i = 0; i < 4; i += 1) {
    await band.press({ key: 'warm-add' })
    await settle()
    const t = await text(band)
    expect(t, `press ${i + 1}`).toContain(`warm until ${expected[i]![0]}`)
    expect(t, `press ${i + 1}`).toContain(expected[i]![1])
    expect(t, `press ${i + 1}`).toContain(`${i + 1}/4h`)
  }
  expect(await band.find({ key: 'warm-add' }), 'no 5th press').toBeUndefined()
  expect(forks.length, 'pressing alone sends nothing').toBe(0)
  await band.press({ key: 'warm-stop' })
  await releaseAll(timers)
  await band.unmount()
})

test('pings go out 10 minutes before each cold time, then the window ends on time', async ($, on) => {
  const clock = { now: at(17, 10) }, timers: any[] = [], forks: number[] = []
  setup(on, clock, timers, forks)
  await reply($)
  clock.now = at(17, 30)
  const band: any = await mount($)
  await band.press({ key: 'warm-add' }) // warm until 7:10
  await settle()
  expect(timers[timers.length - 1].ms, 'first ping planned for 6:00').toBe(30 * 60000)
  await fireAt(clock, timers, at(18, 0))
  expect(forks).toEqual([at(18, 0)])
  expect(await text(band)).toContain('(cold 7:00 PM)')
  expect(timers[timers.length - 1].ms, 'second ping planned for 6:50').toBe(50 * 60000)
  await fireAt(clock, timers, at(18, 50))
  expect(forks).toEqual([at(18, 0), at(18, 50)])
  expect(await text(band)).toContain('(cold 7:50 PM)')
  expect(await text(band)).toContain('2 pings')
  // Covered now: the next wake-up is the end of the window at 7:10, with no third ping.
  expect(timers[timers.length - 1].ms).toBe(20 * 60000)
  await fireAt(clock, timers, at(19, 10))
  expect(forks.length).toBe(2)
  expect(await text(band)).not.toContain('warm until')
  expect(await text(band)).not.toContain('stopped')
  await releaseAll(timers)
  await band.unmount()
})

test('sending a message does not end keep warm; Stop does', async ($, on) => {
  const clock = { now: at(17, 10) }, timers: any[] = [], forks: number[] = []
  setup(on, clock, timers, forks)
  await reply($)
  clock.now = at(17, 30)
  const band: any = await mount($)
  await band.press({ key: 'warm-add' }) // warm until 7:10
  await settle()
  await $.prompt.submit({ text: 'I am back, continue please', wait: false } as any)
  await settle()
  expect(await text(band)).toContain('warm until 7:10 PM')
  expect(await text(band)).toContain('1/4h')
  // The turn finishes at 5:40: cold moves to 6:40, and the next ping is re-planned for 6:30.
  clock.now = at(17, 40)
  await reply($)
  await settle()
  expect(await text(band)).toContain('warm until 7:10 PM')
  expect(timers[timers.length - 1].ms, 'ping re-planned from the new cold time').toBe(50 * 60000)
  await fireAt(clock, timers, at(18, 30))
  expect(forks).toEqual([at(18, 30)])
  await band.press({ key: 'warm-stop' })
  await settle()
  expect(await text(band)).not.toContain('warm until')
  await releaseAll(timers)
  await band.unmount()
})

test('a message clears an old "stopped" note', async ($, on) => {
  const clock = { now: at(17, 10) }, timers: any[] = [], forks: number[] = []
  setup(on, clock, timers, forks, GONE)
  await reply($)
  clock.now = at(17, 30)
  const band: any = await mount($)
  await band.press({ key: 'warm-add' })
  await settle()
  await fireAt(clock, timers, at(18, 0))
  expect(await text(band)).toContain('keep warm stopped')
  await $.prompt.submit({ text: 'ok', wait: false } as any)
  await settle()
  expect(await text(band)).not.toContain('stopped')
  await releaseAll(timers)
  await band.unmount()
})

test('a ping that finds the cache gone stops and says why', async ($, on) => {
  const clock = { now: at(17, 10) }, timers: any[] = [], forks: number[] = []
  setup(on, clock, timers, forks, GONE)
  await reply($)
  clock.now = at(17, 30)
  const band: any = await mount($)
  await band.press({ key: 'warm-add' })
  await settle()
  await fireAt(clock, timers, at(18, 0))
  expect(forks.length).toBe(1)
  expect(await text(band)).toContain('keep warm stopped')
  expect(await text(band)).toContain('cache already gone')
  await releaseAll(timers)
  await band.unmount()
})

test('never pings a cold cache (the PC slept past the cold time)', async ($, on) => {
  const clock = { now: at(17, 10) }, timers: any[] = [], forks: number[] = []
  setup(on, clock, timers, forks)
  await reply($)
  clock.now = at(17, 30)
  const band: any = await mount($)
  await band.press({ key: 'warm-add' })
  await settle()
  await fireAt(clock, timers, at(18, 20)) // woke up after 6:10
  expect(forks.length).toBe(0)
  expect(await text(band)).toContain('went cold before the ping')
  await releaseAll(timers)
  await band.unmount()
})

test('a cold cache shows no button; Stop clears it', async ($, on) => {
  const clock = { now: at(17, 10) }, timers: any[] = [], forks: number[] = []
  setup(on, clock, timers, forks)
  await reply($)
  clock.now = at(18, 30) // cold since 6:10
  const band: any = await mount($)
  expect(await band.find({ key: 'warm-add' })).toBeUndefined()
  await band.unmount()
  clock.now = at(17, 30)
  const band2: any = await mount($)
  await band2.press({ key: 'warm-add' })
  await settle()
  await band2.press({ key: 'warm-stop' })
  await settle()
  expect(await text(band2)).not.toContain('warm until')
  await releaseAll(timers)
  expect(forks.length).toBe(0)
  await band2.unmount()
})

test('after a reload the plan gets its timer back', async ($, on) => {
  const clock = { now: at(17, 10) }, timers: any[] = [], forks: number[] = []
  setup(on, clock, timers, forks)
  on('session.start', async () => ({ cwd: 'C:/work' }) as any)
  on('command.register', async () => ({ value: undefined }) as any)
  on('clock.every', async () => ({ value: undefined }) as any)
  await reply($)
  clock.now = at(17, 30)
  const band: any = await mount($)
  await band.press({ key: 'warm-add' })
  await settle()
  const before = timers.length
  clock.now = at(17, 40)
  await ($ as any).session.start({ cwd: 'C:/work', surface: 'terminal', isInteractive: true })
  await settle()
  expect(timers.length, 'a new timer was planned').toBe(before + 1)
  expect(timers[timers.length - 1].ms, 'still aimed at the 6:00 ping').toBe(20 * 60000)
  await band.press({ key: 'warm-stop' })
  await releaseAll(timers)
  await band.unmount()
})

test('a compaction stops it and says why', async ($, on) => {
  const clock = { now: at(17, 10) }, timers: any[] = [], forks: number[] = []
  setup(on, clock, timers, forks)
  await reply($)
  clock.now = at(17, 30)
  const band: any = await mount($)
  await band.press({ key: 'warm-add' })
  await settle()
  await ($ as any).session.compact({ trigger: 'manual', messages: [{ role: 'user', text: 'summary of the chat so far', toolUses: [] }] })
  await settle()
  expect(await text(band)).toContain('compacted')
  await releaseAll(timers)
  expect(forks.length).toBe(0)
  await band.unmount()
})

test('"Until I stop" keeps pinging past 4 hours and survives a message until Stop', async ($, on) => {
  const clock = { now: at(17, 10) }, timers: any[] = [], forks: number[] = []
  setup(on, clock, timers, forks)
  await reply($)
  clock.now = at(17, 30)
  const band: any = await mount($)
  await band.press({ key: 'warm-forever' })
  await settle()
  expect(await text(band)).toContain('until you stop')
  expect(await band.find({ key: 'warm-add' }), 'no +1h button while it runs forever').toBeUndefined()
  expect(await band.find({ key: 'warm-forever' })).toBeUndefined()
  // Cold 6:10, so pings at 6:00, then every 50 minutes, well past the 4-hour cap that +1h presses have.
  let t = at(18, 0)
  for (let i = 0; i < 7; i += 1) {
    expect(timers[timers.length - 1].ms, `ping ${i + 1} planned`).toBe(i === 0 ? 30 * 60000 : 50 * 60000)
    await fireAt(clock, timers, t)
    t += 50 * 60000
  }
  expect(forks.length).toBe(7)
  expect(await text(band)).toContain('7 pings so far')
  await $.prompt.submit({ text: 'still here', wait: false } as any)
  await settle()
  expect(await text(band)).toContain('until you stop')
  await band.press({ key: 'warm-stop' })
  await settle()
  expect(await text(band)).not.toContain('until you stop')
  expect(await band.find({ key: 'warm-forever' }), 'button back after Stop').toBeDefined()
  await releaseAll(timers)
  expect(forks.length, 'nothing after Stop').toBe(7)
  await band.unmount()
})

test('"Until I stop" after +1h presses switches the window to no end', async ($, on) => {
  const clock = { now: at(17, 10) }, timers: any[] = [], forks: number[] = []
  setup(on, clock, timers, forks)
  await reply($)
  clock.now = at(17, 30)
  const band: any = await mount($)
  await band.press({ key: 'warm-add' }) // warm until 7:10
  await settle()
  await band.press({ key: 'warm-forever' })
  await settle()
  expect(await text(band)).toContain('until you stop')
  expect(await text(band)).not.toContain('7:10 PM')
  await band.press({ key: 'warm-stop' })
  await releaseAll(timers)
  await band.unmount()
})
// Run the plan forward: each step moves the clock to the newest timer's time and fires it, until it stops.
const runUntilStopped = async (band: any, clock: { now: number }, timers: { ms: number; fire: () => void }[], maxSteps = 100) => {
  for (let i = 0; i < maxSteps; i += 1) {
    if ((await text(band)).includes('stopped')) return
    const last = timers[timers.length - 1]!
    clock.now += last.ms
    last.fire()
    await settle()
  }
  throw new Error('never stopped')
}

test('"Until I stop" ends itself after 24 hours with no message, and says why', async ($, on) => {
  const clock = { now: at(17, 10) }, timers: any[] = [], forks: number[] = []
  setup(on, clock, timers, forks)
  await reply($)
  clock.now = at(17, 30)
  const band: any = await mount($)
  await band.press({ key: 'warm-forever' })
  await settle()
  expect(await text(band)).toContain('off after 24h idle')
  await runUntilStopped(band, clock, timers)
  expect(clock.now, 'ends exactly 24h after the press').toBe(at(17, 30) + 24 * 60 * 60000)
  expect(await text(band)).toContain('keep warm stopped: no message for 24 hours')
  // Pings at 6:00 PM, then every 50 minutes while the next cold time is still before the cap.
  expect(forks.length).toBe(28)
  expect(forks.every(f => f < at(17, 30) + 24 * 60 * 60000)).toBe(true)
  await releaseAll(timers)
  await band.unmount()
})

test('a message pushes the 24-hour idle cap back', async ($, on) => {
  const clock = { now: at(17, 10) }, timers: any[] = [], forks: number[] = []
  setup(on, clock, timers, forks)
  await reply($)
  clock.now = at(17, 30)
  const band: any = await mount($)
  await band.press({ key: 'warm-forever' })
  await settle()
  await fireAt(clock, timers, at(18, 0)) // first ping
  await fireAt(clock, timers, at(18, 50)) // second ping
  const sentAt = clock.now
  await $.prompt.submit({ text: 'quick question', wait: false } as any)
  await settle()
  await runUntilStopped(band, clock, timers)
  expect(clock.now, 'ends 24h after the message, not the press').toBe(sentAt + 24 * 60 * 60000)
  await releaseAll(timers)
  await band.unmount()
})
