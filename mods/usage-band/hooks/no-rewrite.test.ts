import { test, expect } from 'claude-code/testing'

// The bar only suggests: requests pass through with the model and effort exactly as sent, the
// suggestion shows, and there are no Auto buttons and no model/effort labels.

test('the bar never rewrites a request; suggestion shown, no Auto buttons', async ($, on) => {
  let seen: any = null
  on('clock.now', async () => ({ value: Date.parse('2030-01-15T08:00:00Z') }) as any)
  on('session.usage', async () => ({ value: { rateLimits: [], context: { percent: 12, tokens: 24000 }, cost: { usd: 1 } } }) as any)
  on('session.model', async () => ({ value: 'claude-sonnet-5-5' }) as any)
  on('prompt.submit', async (_b, e: any) => ({ text: e.text }) as any)
  on('turn.step', async function* (_b, e: any) {
    seen = e // what actually reaches the model
    return { turnId: e.turnId, index: e.index, answer: 'ok', toolUses: [] } as any
  })
  on('ui.render', async (b, e) => (b.ui.resolve(e) as any).Box({ children: [] }))

  await $.prompt.submit({ text: 'please review the design and tradeoffs here', wait: false } as any)

  const stream: any = ($.turn.step as any)({ turnId: 't1', index: 0, model: 'claude-sonnet-5-5', effort: 'medium', messageCount: 3 })
  if (stream && typeof stream[Symbol.asyncIterator] === 'function') {
    for await (const _chunk of stream) {
      // drain
    }
  } else {
    await stream
  }
  expect(seen, 'step reached the model').not.toBeNull()
  expect(seen.model, 'model unchanged').toBe('claude-sonnet-5-5')
  expect(seen.effort, 'effort unchanged').toBe('medium')

  for (const surface of ['desktop', 'terminal'] as const) {
    const band = await $.ui.mount({
      plugin: 'usage-band',
      surface,
      component: 'AbovePrompt',
      props: { hasSurvey: false, isWorking: false, maxRows: 6 },
    } as any)
    expect(await band.find({ text: /suggest/ }), 'suggestion shown').toBeDefined()
    expect(await band.find({ text: /Opus 5\.5, effort high/ }), 'judgment prompt suggests Opus high').toBeDefined()
    expect(await band.find({ key: 'model-toggle' }), 'no Auto model button').toBeUndefined()
    expect(await band.find({ key: 'auto-toggle' }), 'no Auto effort button').toBeUndefined()
    expect(await band.find({ text: /auto off/ }), 'no auto wording').toBeUndefined()
    // the "model ... | effort ..." labels go with the auto controls
    expect(await band.find({ text: /Sonnet 5\.5/ }), 'no current-model label').toBeUndefined()
    expect(await band.find({ text: /^model $/ }), 'no model label').toBeUndefined()
    expect(await band.find({ text: /^effort $/ }), 'no effort label').toBeUndefined()
    await band.unmount()
  }
})
