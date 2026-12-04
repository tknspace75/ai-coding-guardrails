import { test, expect } from 'claude-code/testing'

// The suggestion on the bar: the right model and effort for the prompt just sent, and a reason that
// names the word it matched. Cases are prompts of the kinds a plain keyword match gets wrong.

const CASES: [string, RegExp, RegExp][] = [
  // [prompt, expected suggestion, expected reason]
  ['what are the trade-offs between these two options', /Opus 5\.5, effort high/, /judgment work: "trade-offs"/],
  ['Read NOTES.md in C:\\work\\my-app and summarize it', /Sonnet 5\.5, effort medium/, /standard task/],
  // Tighter rules: a critical word needs an action next to it; a mention is not enough.
  ['check the production logs from yesterday please', /Sonnet 5\.5, effort medium/, /standard task/],
  ['restart the production web server with the new config', /Opus 5\.5, effort xhigh/, /live system: "production \+ restart"/],
  ['go ahead and delete all the other draft notes we are not using', /Sonnet 5\.5/, /./],
  ['delete the old backup files in that folder', /Opus 5\.5, effort xhigh/, /hard to undo: "delete \+ backup/],
  ['we need to save on token costs this week', /Sonnet 5\.5, effort medium/, /standard task/],
  ['Should we upgrade the dependency now?', /Sonnet 5\.5, effort high/, /quick judgment call: "should we"/],
  // Money words inside a pasted block are not the ask: the paste is ignored.
  // The wrapper matches text the Claude Code app inserts; it can change between versions.
  ['<pasted_content id="35d9"> charge the card and send the invoice </pasted_content id="35d9"> thoughts on this one please', /Sonnet 5\.5/, /./],
  ['https://example.com/talks/caching?t=377', /Opus 5\.5, effort high/, /a link to review/],
  ['draft the reply first and let me review it before anything goes out', /Sonnet 5\.5, effort medium/, /standard task/],
  ['what is the recommended order, and are there any bugs left to fix?', /Opus 5\.5, effort high/, /judgment work: "recommended"/],
  ['rotate the api key for the mail service', /Opus 5\.5, effort xhigh/, /security: "apikey \+ rotate"/],
  ['review the architecture of the relay', /Opus 5\.5, effort high/, /judgment work: "review"/],
  ['decide whether to change the relay architecture to queues', /Opus 5\.5, effort xhigh/, /architecture decision/],
  ['charge the card for the annual plan', /Opus 5\.5, effort xhigh/, /money: "charge the"/],
  ['refund the customer for the duplicate order', /Opus 5\.5, effort xhigh/, /money: "refund the"/],
  ['update the pricing page copy', /Opus 5\.5, effort xhigh/, /money: "pricing \+ update"/],
  ['commit and push everything to master safely', /Sonnet 5\.5, effort low/, /small edit: "commit"/],
  ['write the monthly usage and uptime reports', /Sonnet 5\.5, effort high/, /build or research: "reports"/],
  ['find out why this happened and fix the cause', /Opus 5\.5, effort high/, /judgment work: "why this happened"/],
]

const setup = (on: any) => {
  on('clock.now', async () => ({ value: Date.parse('2030-01-15T08:00:00Z') }) as any)
  on('session.usage', async () => ({ value: { rateLimits: [], context: { percent: 12, tokens: 24000 }, cost: { usd: 1 } } }) as any)
  on('session.model', async () => ({ value: 'claude-opus-5-5' }) as any)
  on('prompt.submit', async (_b: any, e: any) => ({ text: e.text }) as any)
  on('ui.render', async (b: any, e: any) => (b.ui.resolve(e) as any).Box({ children: [] }))
}

// The key a single typed character carries on a prompt.edit.
const pressed = (ch: string): any => ({ key: ch })

const band = ($: any) =>
  $.ui.mount({ plugin: 'usage-band', surface: 'terminal', component: 'AbovePrompt', props: { hasSurvey: false, isWorking: false, maxRows: 6 } } as any)

test('each sample prompt gets the right pick and a reason naming the word', async ($, on) => {
  setup(on)
  for (const [text, pick, why] of CASES) {
    await $.prompt.submit({ text, wait: false } as any)
    const b = await band($)
    expect(await b.find({ text: pick }), `pick for: ${text}`).toBeDefined()
    expect(await b.find({ text: why }), `reason for: ${text}`).toBeDefined()
    await b.unmount()
  }
})

test('a short reply keeps the last pick and says so', async ($, on) => {
  setup(on)
  await $.prompt.submit({ text: 'please review the design and tradeoffs here', wait: false } as any)
  await $.prompt.submit({ text: 'go ahead', wait: false } as any)
  const b = await band($)
  expect(await b.find({ text: /Opus 5\.5, effort high/ }), 'pick kept').toBeDefined()
  expect(await b.find({ text: /same as last ask, judgment work/ }), 'reason says it carried over').toBeDefined()
  await b.unmount()
  // A second short reply does not stack the label.
  await $.prompt.submit({ text: 'yes', wait: false } as any)
  const b2 = await band($)
  expect(await b2.find({ text: /same as last ask, same as last ask/ }), 'no doubled label').toBeUndefined()
  await b2.unmount()
})

test('a resumed big chat says a switch MAY re-read, not that it is cheap', async ($, on) => {
  on('clock.now', async () => ({ value: Date.parse('2030-01-15T08:00:00Z') }) as any)
  on('session.usage', async () => ({ value: { rateLimits: [], context: { percent: 60, tokens: 500000 }, cost: { usd: 1 } } }) as any)
  on('session.model', async () => ({ value: 'claude-opus-5-5' }) as any)
  on('prompt.submit', async (_b: any, e: any) => ({ text: e.text }) as any)
  on('ui.render', async (b: any, e: any) => (b.ui.resolve(e) as any).Box({ children: [] }))
  on('session.start', async () => ({ cwd: 'C:/work/my-app' }) as any)
  on('command.register', async () => ({ value: undefined }) as any)
  on('clock.every', async () => ({ value: undefined }) as any)
  // A resumed 500k chat: the session starts on Opus with the size known, but no reply seen yet.
  await ($.session as any).start({ cwd: 'C:/work/my-app', surface: 'terminal', isInteractive: true })
  await $.prompt.submit({ text: 'commit and push everything to master safely', wait: false } as any)
  const b = await band($)
  expect(await b.find({ text: /a switch may re-read 500k/ }), 'honest tip').toBeDefined()
  expect(await b.find({ text: /a switch is cheap now/ }), 'no false cheap tip').toBeUndefined()
  await b.unmount()
})

test('the label says whether the suggestion is from your draft or your last sent prompt', async ($, on) => {
  setup(on)
  on('prompt.edit', async (_b: any, e: any) => ({ text: e.text + (e.inputText ?? ''), cursor: 0 }) as any)
  await ($ as any).prompt.edit({ origin: { kind: 'composer' }, key: pressed('e'), text: 'please review the design and tradeoffs her', cursor: 42, start: 42, end: 42, inputText: 'e' })
  const b = await band($)
  expect(await b.find({ text: /suggest \(typing\)/ }), 'while typing').toBeDefined()
  await b.unmount()
  await $.prompt.submit({ text: 'commit and push everything to master safely', wait: false } as any)
  const b2 = await band($)
  expect(await b2.find({ text: /suggest \(last prompt\)/ }), 'after sending').toBeDefined()
  expect(await b2.find({ text: /suggest \(typing\)/ }), 'typing label gone').toBeUndefined()
  await b2.unmount()
})

test('text dropped in all at once (a fill) also updates the pick', async ($, on) => {
  setup(on)
  on('prompt.fill', async () => ({ isFilled: true }) as any)
  await ($ as any).prompt.fill({ text: 'please review the design of the usage bar', mode: 'replace' })
  const b = await band($)
  expect(await b.find({ text: /suggest \(dictation\/paste\)/ })).toBeDefined()
  expect(await b.find({ text: /judgment work: "review"/ })).toBeDefined()
  await b.unmount()
})

// Dictation on desktop arrives as ONE prompt.edit with many characters and no single key.
test('a big chunk with no key (dictation or paste) is labelled apart from typing', async ($, on) => {
  setup(on)
  on('prompt.edit', async (_b: any, e: any) => ({ text: e.text + (e.inputText ?? ''), cursor: (e.text + (e.inputText ?? '')).length }) as any)
  await ($ as any).prompt.edit({ origin: { kind: 'composer' }, text: '', cursor: 0, start: 0, end: 0, inputText: 'please review the design of the bar' })
  const b = await band($)
  expect(await b.find({ text: /suggest \(dictation\/paste\)/ }), 'dictated chunk').toBeDefined()
  await b.unmount()
  const t = 'please review the design of the bar'
  await ($ as any).prompt.edit({ origin: { kind: 'composer' }, key: pressed('s'), text: t, cursor: t.length, start: t.length, end: t.length, inputText: 's' })
  const b2 = await band($)
  expect(await b2.find({ text: /suggest \(typing\)/ }), 'one typed key').toBeDefined()
  await b2.unmount()
})

// A paste must not show '(typing)'. A paste can arrive with a key (Ctrl+V); its size decides.
test('a pasted chunk that carries a key is still labelled dictation/paste', async ($, on) => {
  setup(on)
  on('prompt.edit', async (_b: any, e: any) => ({ text: e.text + (e.inputText ?? ''), cursor: (e.text + (e.inputText ?? '')).length }) as any)
  await ($ as any).prompt.edit({ origin: { kind: 'composer' }, key: pressed('v'), text: '', cursor: 0, start: 0, end: 0, inputText: 'please review the design of the bar' })
  const b = await band($)
  expect(await b.find({ text: /suggest \(dictation\/paste\)/ }), 'pasted chunk').toBeDefined()
  await b.unmount()
})
