// usage-band: a one-line usage bar above the prompt. It shows the rate-limit windows, context use,
// an estimate of the prompt-cache time left and the cost of the last prompt and the session, plus a
// model/effort suggestion for the prompt being typed and an opt-in keep-warm for the prompt cache.
// It helps the user see limits and spend before they bite, without leaving the chat.
// It runs on the app's mod host API (the 'claude-code' module: $.model.fork, $.prompt.submit,
// $.command.run, ui.render AbovePrompt). That is the host's own API, not a public SDK; check the
// host's mod docs for your version, as these calls can change between versions.
import { atom, read, update } from 'claude-code'
import type { BoxProps, ButtonProps, ElementConstructor, MarkdownProps, EngineInterface, Register, RenderElement, SessionContextUsage, SessionRateLimit, Timer, TurnUsage } from 'claude-code'

import type { Rec, Spend, Windows } from '../types'

const windows = atom({ plugin: 'usage-band', key: 'windows' } as const, {})
const tick = atom({ plugin: 'usage-band', key: 'tick' } as const, 0)
const isHidden = atom({ plugin: 'usage-band', key: 'isHidden' } as const, false)
const rec = atom({ plugin: 'usage-band', key: 'rec' } as const, null)
// Where the shown suggestion came from: the draft being typed, or the last prompt sent. Shown on the
// bar so the user knows which prompt it is about (on desktop it only changed after sending).
const recSource = atom({ plugin: 'usage-band', key: 'recSource' } as const, '')
const lastReply = atom({ plugin: 'usage-band', key: 'lastReply' } as const, null)
const model = atom({ plugin: 'usage-band', key: 'model' } as const, '')
const session = atom({ plugin: 'usage-band', key: 'session' } as const, { tokens: 0, cached: 0 })
const last = atom({ plugin: 'usage-band', key: 'last' } as const, null)
// Keep warm (opt-in, only after the user presses it): each ping is one small model request, billed
// like any other, that re-reads the cached chat so the cache does not expire.
// Each press adds WARM_STEP_MIN to "warm until", up to WARM_MAX_PRESSES.
// While armed and idle, one silent ping ($.model.fork) goes out PING_LEAD_MIN before the cache would
// go cold, until the cold time reaches "warm until". Stop, a compaction, a failed ping or a cold cache ends it; the user
// sending a message does NOT. The bar shows the planned pings and a Stop button while it runs.
const warmUntil = atom({ plugin: 'usage-band', key: 'warmUntil' } as const, null)
const warmPresses = atom({ plugin: 'usage-band', key: 'warmPresses' } as const, 0)
const warmPings = atom({ plugin: 'usage-band', key: 'warmPings' } as const, 0)
const warmNote = atom({ plugin: 'usage-band', key: 'warmNote' } as const, '')
// "Until I stop": pings go on until Stop, a compaction or a failed ping, with one
// safety cap: 24 hours with no message from the user ends it. In this mode warmUntil holds that idle
// deadline (last message or press + WARM_IDLE_CAP_MIN), pushed back by each message they send.
const warmForever = atom({ plugin: 'usage-band', key: 'warmForever' } as const, false)
// The prompt-cache lifetime the bar assumes. Anthropic's prompt-caching docs give a 5-minute default
// and a 1-hour lifetime as an opt-in; the real lifetime depends on the plan and settings, and the mod
// cannot see it, so the bar's cache time is an estimate (shown with "~"). The default below, 60, assumes
// the 1-hour lifetime: on the 5-minute default the bar overstates the time left and keep-warm pings too
// late, so set CACHE_TTL_MIN to match your setup. Keep-warm needs it at least 30 minutes longer than
// PING_LEAD_MIN and refuses to start otherwise (pings would repeat back to back), so it only fits the
// 1-hour lifetime. Each reply refreshes the cache.
// Switching models forfeits it whatever the timer says.
const CACHE_TTL_MIN = 60
const CACHE_WARN_MIN = 10

// Medium gray for every non-number piece of text.
const LABEL = '#b0b0b0'

const SEP = ' | '
const DOT = ' \u00b7 '

// ---------- data shaping ----------

const toWindows = (limits: SessionRateLimit[], context: SessionContextUsage): Windows => {
  const five = limits.find(r => r.kind === 'five_hour')
  const week = limits.find(r => r.kind === 'seven_day')

  return {
    five: five ? { pct: five.percentUsed, resetsAt: five.resetsAt } : undefined,
    week: week ? { pct: week.percentUsed, resetsAt: week.resetsAt } : undefined,
    ctx: context.percent,
    ctxTokens: context.tokens,
  }
}

const sumTokens = (u: Pick<TurnUsage, 'input_tokens' | 'output_tokens' | 'cache_read_input_tokens' | 'cache_creation_input_tokens'>): number =>
  u.input_tokens + u.output_tokens + u.cache_read_input_tokens + u.cache_creation_input_tokens

// ---------- formatting ----------

const until = (iso: string | undefined, now: number): string => {
  if (!iso) return ''
  const mins = Math.max(0, Math.round((Date.parse(iso) - now) / 60000))
  if (mins < 60) return `${mins}m`
  const hours = Math.floor(mins / 60)
  if (hours < 48) return `${hours}h ${mins % 60}m`

  return `${Math.floor(hours / 24)}d ${hours % 24}h`
}

const tok = (n: number): string =>
  n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1000 ? `${Math.round(n / 1000)}k` : `${n}`

const usd = (n: number | undefined): string =>
  n === undefined ? '' : n < 0.01 ? '<$0.01' : n < 100 ? `$${n.toFixed(2)}` : `$${Math.round(n)}`

type Heat = 'ok' | 'warn' | 'crit'

const levelOf = (pct: number): Heat => (pct >= 90 ? 'crit' : pct >= 70 ? 'warn' : 'ok')

const family = (m: string): string => {
  const t = m.toLowerCase()

  return t.includes('fable') ? 'fable' : t.includes('opus') ? 'opus' : t.includes('sonnet') ? 'sonnet' : t.includes('haiku') ? 'haiku' : t
}

// ---------- recommender: keyword rules mirroring the route-models tiers ----------
// A rough hint only: the first matching rule wins (critical, judgment, a link, a pasted report,
// a short reply keeps the last pick, light, build, long, standard). It never switches anything;
// the user runs /model themselves. The reason names the word that matched, so a wrong pick is
// easy to see. Tuned against a sample of real prompts: links, folder paths and pasted reports
// were the main sources of wrong picks.

// Critical (Opus xhigh) needs an ACTION, not a mention: a pasted log that mentions
// "payments", or a question about what "prod" means, is not money or live-system work.
// Each rule: the topic word, and what must sit within NEAR words of it for the prompt to count.
const NEAR = 6
const ACTS = /^(change[sd]?|changing|update[sd]?|updating|edit(?:s|ed|ing)?|fix(?:es|ed|ing)?|modify|tweak|tune|adjust|set|enable|disable|restart|start|stop|deploy|ship|push|release|run|apply|send|submit|charge|cancel|rotate|reset|store|share|expose|leak|paste|save|write|draft|sign|launch|build|implement|add|create|remove|move|migrate|switch|turn|raise|lower|increase|decrease|redesign|decide|choose|pick)$/
const DELETE_OBJECTS = /^(files?|folders?|database|db|tables?|branch(?:es)?|repos?|records?|rows?|data|backups?|accounts?|users?|stash(?:es)?|commits?|projects?|bucket|vault)$/
type Critical = { topic: RegExp; near: RegExp; why: string }
const CRITICAL: Critical[] = [
  { topic: /^(stripe|refunds?|chargebacks?|payments?|invoices?|payouts?|billing|pricing|prices?)$/, near: ACTS, why: 'money' },
  { topic: /^(production|prod|live)$/, near: ACTS, why: 'live system' },
  { topic: /^(delete|deleting|wipe|wiping|drop|migrations?|schema)$/, near: DELETE_OBJECTS, why: 'hard to undo' },
  { topic: /^(credentials?|passwords?|secrets?|apikeys?|oauth)$/, near: ACTS, why: 'security' },
  { topic: /^(contracts?|nda|legal|privacy)$/, near: ACTS, why: 'client or legal copy' },
  // route-models puts architecture DECISIONS in the critical tier; reviewing one is judgment work.
  { topic: /^(architecture)$/, near: /^(decide|decision|change|changes|redesign|choose|pick|switch|rework)$/, why: 'architecture decision' },
]
// Actions critical on their own, wherever they appear.
const ALWAYS_CRITICAL: [RegExp, string][] = [
  [/\b(deploy(?:ing)? to (?:prod|production)|rollback|roll back|force.?push|drop table|db (?:reset|push)|go live)\b/, 'hard to undo'],
  [/\b(refund (?:the|her|him|them|it|a|an)|charge (?:the|her|him|them|a|an|card))\b/, 'money'],
]

const criticalHit = (t: string): { why: string; word: string } | null => {
  for (const [re, why] of ALWAYS_CRITICAL) {
    const m = t.match(re)
    if (m) return { why, word: m[0] }
  }
  const words = t.replace(/\bapi keys?\b/g, 'apikey').split(/[^a-z0-9$']+/).filter(Boolean)
  for (const rule of CRITICAL) {
    for (let i = 0; i < words.length; i += 1) {
      if (!rule.topic.test(words[i]!)) continue
      const around = words.slice(Math.max(0, i - NEAR), i + NEAR + 1)
      const act = around.find((w, k) => k !== Math.min(i, NEAR) && rule.near.test(w))
      if (act) return { why: rule.why, word: `${words[i]} + ${act}` }
    }
  }
  return null
}
// Word endings matter: \b stops "recommend" matching "recommended", so each verb lists its forms.
const JUDGMENT = /\b(review(?:s|ed|ing)?|audit(?:s|ed|ing)?|design(?:s|ed|ing)?|strateg(?:y|ies)|brainstorm(?:s|ed|ing)?|evaluat(?:e|es|ed|ing)|compar(?:e|es|ed|ing)|trade.?offs?|analy[sz](?:e|es|ed|ing|is)|vet(?:ted|ting)?|roast|pressure.?test|plan(?:s|ned|ning)?|advis(?:e|ed|ing)|recommend(?:s|ed|ing|ation|ations)?|should (?:we|i)|validat(?:e|es|ed|ing)|verif(?:y|ies|ied|ying)|double.?check|fact.?check|investigat(?:e|es|ed|ing)|debug(?:s|ged|ging)?|root cause|why (?:did |does |is )?(?:this|that|it) happen(?:s|ed|ing)?|bugs?|broken|not working|crash(?:es|ed)?|(?:do|don'?t) you think|are you sure|angles|better than|improv(?:e|es|ed|ing)|pros and cons|worth it)\b/
const QUICK_CALL = /^(should (?:we|i)|advis(?:e|ed|ing)|recommend(?:s|ed|ing|ation|ations)?|(?:do|don'?t) you think|are you sure|better than|worth it|pros and cons)$/
const JUDGMENT_DEEP = /\b(review(?:s|ed|ing)?|audit(?:s|ed|ing)?|design(?:s|ed|ing)?|strateg(?:y|ies)|brainstorm(?:s|ed|ing)?|evaluat(?:e|es|ed|ing)|compar(?:e|es|ed|ing)|analy[sz](?:e|es|ed|ing|is)|roast|pressure.?test|investigat(?:e|es|ed|ing)|debug(?:s|ged|ging)?|root cause|comprehensive(?:ly)?|bugs?|broken|not working|crash(?:es|ed)?)\b/
const QUICK_CALL_WORDS = 25
const BUILD = /\b(build(?:s|ing)?|implement(?:s|ed|ing)?|refactor(?:s|ed|ing)?|integrat(?:e|es|ed|ing)|wire up|research(?:ed|ing)?|reports?|write (?:a |the )?(?:script|code|function|test))\b/
const LIGHT = /\b(typo|rename|commit|push|status|where is|what is|show me|list|open|quick)\b/

// Words that are not the user's ask: pasted blocks, links and folder paths (a project folder name
// in a path read as a topic word), and "let me review" (the user reviewing, not Claude).
const clean = (text: string): string =>
  text
    .toLowerCase()
    // Matches the paste tag the Claude Code app inserts; it can change between versions.
    // The closing tag can carry attributes too; an unclosed paste runs to the end.
    .replace(/<pasted_content[^>]*>[\s\S]*?(?:<\/pasted_content[^>]*>|$)/g, ' ')
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/\b[a-z]:[\\/][^\s)\]"'`]*/g, ' ')
    // The lookbehind starts a path only at the start of a run, so a long slash-free run is scanned
    // once, not once per character (which would be quadratic on every keystroke). It matches the same
    // paths as a plain scan.
    .replace(/(?<![\w.~-])(?:[\w.~-]+[\\/])+[\w.-]*/g, ' ')
    .replace(/\b(?:let me|i'?ll|i will|i can|so i can|and i'?ll)\s+review\b/g, ' ')

// The model names the bar suggests. They track the route-models skill's tiers (Opus for
// judgment work, Sonnet for standard work); update them here when the models change.
const TOP_MODEL = 'Opus 5.5'
const STANDARD_MODEL = 'Sonnet 5.5'

const recommend = (text: string): Rec | null => {
  const raw = text.toLowerCase()
  const t = clean(text).trim()
  const words = t.split(/\s+/).filter(Boolean).length
  const opus = (effort: string, why: string): Rec => ({ model: TOP_MODEL, effort, why })
  const sonnet = (effort: string, why: string): Rec => ({ model: STANDARD_MODEL, effort, why })

  const hit = criticalHit(t)
  if (hit) return opus('xhigh', `${hit.why}: "${hit.word}"`)
  const j = t.match(JUDGMENT)
  // A short opinion question ("should we install it now?") is a quick call, not deep judgment work
  // (otherwise too many prompts get Opus). Deep words or a long ask keep Opus.
  if (j && QUICK_CALL.test(j[0]) && words < QUICK_CALL_WORDS && !JUDGMENT_DEEP.test(t)) {
    return sonnet('high', `quick judgment call: "${j[0]}"`)
  }
  if (j) return opus('high', `judgment work: "${j[0]}"`)
  if (/https?:\/\//.test(raw)) return opus('high', 'judgment work: a link to review')
  if (/<pasted_content/.test(raw) && words < 4) return opus('high', 'judgment work: a pasted report')
  // A short reply ("yes", "next", "go ahead") continues the last ask: keep its pick.
  if (words < 4) return null
  if (words <= 12) {
    const m = t.match(LIGHT)
    if (m) return sonnet('low', `quick lookup or small edit: "${m[0]}"`)
  }
  const b = t.match(BUILD)
  if (b) return sonnet('high', `standard build or research: "${b[0]}"`)
  if (words > 60) return sonnet('high', 'long, multi-part ask')

  return sonnet('medium', 'standard task')
}

const CARRIED = 'same as last ask, '
const carried = (r: Rec): Rec => (r.why.startsWith(CARRIED) ? r : { ...r, why: `${CARRIED}${r.why}` })

type Seg = { key: string; label: string; value: string; note?: string; money?: string; level: Heat; warnNote?: string }

const buildSegs = (w: Windows, replied: number | null, l: Spend | null, s: Spend, now: number): Seg[] => {
  const segs: Seg[] = []
  const cacheLeft = replied === null ? null : CACHE_TTL_MIN - Math.floor((now - replied) / 60000)

  if (w.five) {
    segs.push({ key: 'five', label: '5h', value: `${Math.round(w.five.pct)}%`, level: levelOf(w.five.pct), warnNote: `resets in ${until(w.five.resetsAt, now)}` })
  }
  if (w.week) {
    segs.push({ key: 'week', label: 'wk', value: `${Math.round(w.week.pct)}%`, level: levelOf(w.week.pct), warnNote: `resets in ${until(w.week.resetsAt, now)}` })
  }
  if (w.ctx !== undefined) {
    segs.push({ key: 'ctx', label: 'context', value: `${Math.round(w.ctx)}%`, level: levelOf(w.ctx), warnNote: w.ctx >= 80 ? '/compact or start fresh' : undefined })
  }
  if (cacheLeft !== null) {
    const value = cacheLeft > 0 ? `~${cacheLeft}m left` : 'cold'
    const coldAt = cacheLeft > 0 && replied !== null ? clockTime(replied + CACHE_TTL_MIN * MIN_MS) : ''
    segs.push({
      key: 'cache',
      label: 'cache',
      value,
      note: coldAt ? `(cold ${coldAt})` : undefined,
      level: cacheLeft > CACHE_WARN_MIN ? 'ok' : 'warn',
      warnNote: coldAt ? `cold ${coldAt}` : undefined,
    })
  }
  if (l) {
    segs.push({ key: 'last', label: 'LP', value: tok(l.tokens - l.cached), note: l.cached > 0 ? `(${tok(l.cached)} cch)` : undefined, money: usd(l.usd), level: 'ok' })
  }
  segs.push({ key: 'session', label: 'session', value: tok(s.tokens - s.cached), note: s.cached > 0 ? `(${tok(s.cached)} cch)` : undefined, money: usd(s.usd), level: 'ok' })

  return segs
}

// ---------- keep warm ----------

const MIN_MS = 60000
const WARM_STEP_MIN = 60
const WARM_MAX_PRESSES = 4
const WARM_IDLE_CAP_MIN = 24 * 60
const PING_LEAD_MIN = 10
const PING_PROMPT = 'Reply with the single word: warm'
// Hours for labels, worked out from the constants so the labels stay true if they change.
const hoursText = (min: number): string => `${Number((min / 60).toFixed(2))}`
const WARM_STEP_LABEL = WARM_STEP_MIN % 60 === 0 ? `${WARM_STEP_MIN / 60}h` : `${WARM_STEP_MIN}m`

// Each ping moves the cold time on by CACHE_TTL_MIN - PING_LEAD_MIN, which is also the gap between
// pings. If that is under a minute (say CACHE_TTL_MIN set to 5 with a 10-minute lead), every ping
// would land in the past and the next would fire a second later, a paid request per second. So
// keep-warm refuses to start, and stops an existing plan, unless the gap is at least 30 minutes
// (at most two paid pings an hour).
const WARM_MIN_GAP_MIN = 30
const warmFits = CACHE_TTL_MIN - PING_LEAD_MIN >= WARM_MIN_GAP_MIN
const WARM_UNFIT = `CACHE_TTL_MIN (${CACHE_TTL_MIN}) must be at least ${WARM_MIN_GAP_MIN} minutes more than PING_LEAD_MIN (${PING_LEAD_MIN}), or pings would repeat back to back`

const coldAtOf = (replied: number | null): number | null => (replied === null ? null : replied + CACHE_TTL_MIN * MIN_MS)

// Each ping lands PING_LEAD_MIN before the cold time, so it moves the cold time on by TTL minus the lead.
const pingsToCover = (coldAt: number, until: number): number =>
  Math.max(0, Math.ceil((until - coldAt) / ((CACHE_TTL_MIN - PING_LEAD_MIN) * MIN_MS)))

const clockTime = (ms: number): string => {
  const d = new Date(ms)
  const h = d.getHours()

  return `${h % 12 || 12}:${String(d.getMinutes()).padStart(2, '0')} ${h >= 12 ? 'PM' : 'AM'}`
}

let warmTimer: Timer | null = null

const cancelWarmTimer = (): void => {
  warmTimer?.cancel()
  warmTimer = null
}

async function stopWarm($: EngineInterface, why: string) {
  cancelWarmTimer()
  await update($, warmUntil, () => null)
  await update($, warmPresses, () => 0)
  await update($, warmPings, () => 0)
  await update($, warmForever, () => false)
  await update($, warmNote, () => why)
}

// Plans the next wake-up: a ping just before the cache would go cold, or the end of the window.
async function scheduleWarm($: EngineInterface) {
  cancelWarmTimer()
  const until = await read($, warmUntil)
  if (until === null) return
  if (!warmFits) return stopWarm($, WARM_UNFIT)
  const now = await $.clock.now()
  if (now >= until) return stopWarm($, (await read($, warmForever)) ? `no message for ${WARM_IDLE_CAP_MIN / 60} hours` : '')
  const coldAt = coldAtOf(await read($, lastReply))
  if (coldAt === null || now >= coldAt) return stopWarm($, 'the cache went cold')
  if (coldAt >= until) {
    warmTimer = $.clock.after(until - now, () => {
      void scheduleWarm($)
    })
    return
  }
  const pingAt = coldAt - PING_LEAD_MIN * MIN_MS
  warmTimer = $.clock.after(Math.max(1000, pingAt - now), () => {
    void pingWarm($)
  })
}

async function pingWarm($: EngineInterface) {
  warmTimer = null
  const until = await read($, warmUntil)
  if (until === null) return
  const now = await $.clock.now()
  const coldAt = coldAtOf(await read($, lastReply))
  if (coldAt === null || now >= coldAt) return stopWarm($, 'the cache went cold before the ping')
  // A turn since this timer was set moved the cold time on: re-plan instead of pinging early.
  if (coldAt >= until || now < coldAt - PING_LEAD_MIN * MIN_MS - 1000) return scheduleWarm($)
  let reply: Awaited<ReturnType<EngineInterface['model']['fork']>>
  try {
    reply = await $.model.fork({ prompt: PING_PROMPT })
  } catch (err) {
    return stopWarm($, `the ping failed (${String(err instanceof Error ? err.message : err).slice(0, 80)})`)
  }
  if (!reply.isAnswered) {
    const why = reply.reason === 'nothing-to-fork' ? 'there is no conversation to keep warm' : reply.reason === 'api-error' ? 'the ping hit an API error' : 'the ping got no reply'
    return stopWarm($, why)
  }
  const u = reply.usage
  await update($, session, s => ({ ...s, tokens: s.tokens + sumTokens(u), cached: s.cached + u.cache_read_input_tokens }))
  // A warm ping reads the chat from the cache and writes only its own line; a big write means the cache was gone.
  if (!(u.cache_read_input_tokens > 0 && u.cache_creation_input_tokens < 0.1 * u.cache_read_input_tokens)) {
    return stopWarm($, `the ping found the cache already gone (re-wrote ${tok(u.cache_creation_input_tokens)})`)
  }
  await update($, lastReply, () => now)
  await update($, warmPings, n => n + 1)

  return scheduleWarm($)
}

async function pressWarm($: EngineInterface) {
  if (!warmFits) {
    $.ui.toast(`Keep warm is off: ${WARM_UNFIT}.`)
    return
  }
  const now = await $.clock.now()
  const coldAt = coldAtOf(await read($, lastReply))
  if (coldAt === null || coldAt - now < MIN_MS) {
    $.ui.toast('Nothing to keep warm: the cache is cold. Send a message first.')
    return
  }
  const presses = await read($, warmPresses)
  if (presses >= WARM_MAX_PRESSES) {
    $.ui.toast(`Keep warm is at its max (${hoursText(WARM_MAX_PRESSES * WARM_STEP_MIN)} hours).`)
    return
  }
  const until = (await read($, warmUntil)) ?? coldAt
  await update($, warmUntil, () => until + WARM_STEP_MIN * MIN_MS)
  await update($, warmPresses, () => presses + 1)
  await update($, warmNote, () => '')
  await scheduleWarm($)
}

async function pressForever($: EngineInterface) {
  if (!warmFits) {
    $.ui.toast(`Keep warm is off: ${WARM_UNFIT}.`)
    return
  }
  const now = await $.clock.now()
  const coldAt = coldAtOf(await read($, lastReply))
  if (coldAt === null || coldAt - now < MIN_MS) {
    $.ui.toast('Nothing to keep warm: the cache is cold. Send a message first.')
    return
  }
  await update($, warmUntil, () => now + WARM_IDLE_CAP_MIN * MIN_MS)
  await update($, warmForever, () => true)
  await update($, warmNote, () => '')
  await scheduleWarm($)
}

// ---------- the live pick while the user types ----------

const BULK_CHARS = 8

// The box text the pick was last worked out from. Dictation can land in the box without any edit event
// reaching the bar, so a light check every 1.5 s picks up
// any text that changed without one.
let lastBoxText = ''
const BOX_CHECK_MS = 1500

// Text that changed in the box with no edit event (dictation): work the pick out from it now.
async function checkBox($: EngineInterface) {
  try {
    const text = (await $.prompt.read()).text
    if (text === lastBoxText) return
    lastBoxText = text
    if (text.trim() !== '') await showDraftPick($, text, 'fill')
  } catch {
    // A box that cannot be read this time is checked again in 1.5 s.
  }
}

// Runs on every keystroke, so it writes state (which redraws the whole band) only when the pick
// actually changed: most keystrokes leave it the same, and a redraw on every key makes the hint lag.
async function showDraftPick($: EngineInterface, draft: string, via: 'typing' | 'fill') {
  const fresh = recommend(draft)
  if (fresh === null) return
  const old = await read($, rec)
  let changed = false
  if (old === null || old.model !== fresh.model || old.effort !== fresh.effort || old.why !== fresh.why) {
    await update($, rec, () => fresh)
    changed = true
  }
  if ((await read($, recSource)) !== via) {
    await update($, recSource, () => via)
    changed = true
  }
  // Text dropped in at once (dictation, paste) has no keystrokes to repaint the band, so the pick
  // would appear only at the next 60-second tick. Ask for a redraw now.
  if (changed) $.ui.invalidate('ui.render')
}

// ---------- one-click actions ----------

const HANDOFF_PROMPT =
  'Run the session-handoff skill now: write the full handoff for this session so a new chat can pick up exactly where we are, without losing any context.'

// The engine's refusal when the session has no terminal of its own (the desktop app).
// Matches text the Claude Code app inserts; it can change between versions.
export const isHeadlessRefusal = (message: string) => /not available in a headless|\(-p \/ SDK\)/i.test(message)

// The wrap-up prompt, sent as if the user typed it. This button asks Claude to COMMIT AND PUSH
// (its label says so); the wrap-up skill decides where they go. The safe-commit rules (path-scoped,
// this session's files only) live once in the wrap-up skill, so this prompt stays short.
export const WRAP_UP_PROMPT =
  "Run the wrap-up skill for this session: update memory with this session's work. " +
  "Then commit and push this session's files, following the skill's safe-commit rules (it decides where they go)."

async function wrapUpNow($: EngineInterface, isWorking: boolean) {
  if (isWorking) {
    $.ui.toast('Claude is still working; press Wrap up & push when it is done.')
    return
  }
  // Sent as the user's own words, the same as typing it.
  await $.prompt.submit({ text: WRAP_UP_PROMPT, asUser: true })
}

async function compactNow($: EngineInterface, isWorking: boolean) {
  if (isWorking) {
    $.ui.toast('Claude is still working; press Compact when it is done.')
    return
  }
  $.ui.toast('Compacting the conversation...')
  try {
    await $.session.compact()
  } catch (err) {
    const why = String(err instanceof Error ? err.message : err)
    // The desktop app runs Claude as an SDK session, where a mod cannot compact directly
    // (the engine refuses). Run /compact as a command instead, the
    // same as typing it (a prompt starting with / is refused: commands go through $.command.run).
    if (!isHeadlessRefusal(why)) {
      $.ui.toast(`Compact failed: ${why.slice(0, 80)}`)
      return
    }
    try {
      await $.command.run({ command: 'compact', args: '' })
    } catch (err2) {
      $.ui.toast(`Compact failed: ${String(err2 instanceof Error ? err2.message : err2).slice(0, 80)}. Type /compact instead.`)
    }
  }
}

async function handoffNow($: EngineInterface) {
  // Sent as the user's own words, so it reads exactly as if they had typed it.
  await $.prompt.submit({ text: HANDOFF_PROMPT, asUser: true })
}

// Every bar button is a LINK CHIP: a pressable markdown link on a filled Box. The app's own
// Button is a tall rounded box no prop can size, and even a plain Button keeps that tall
// shape as its hover shadow; a link has neither, so the chip stays the height of the text
// whatever the app does to its buttons. The link's href is only an address: onLinkPress
// answers the press and nothing opens. The terminal has no such chrome, so there it is a
// plain Button on the same Box. Change the look here and every chip follows.
export const CHIP_BG = '#3a3a3a'
export const CHIP_HOVER_BG = '#4a4a4a'
export const CHIP_HREF = 'https://my-mods.invalid/'

type ChipElements = { Box: ElementConstructor<BoxProps>; Button: ElementConstructor<ButtonProps>; Markdown: ElementConstructor<MarkdownProps> }

export function chip(el: ChipElements, surface: string, key: string, label: string, onPress: () => void): RenderElement {
  const href = `${CHIP_HREF}${key}`
  const inner =
    surface === 'terminal'
      ? el.Button({ key, plain: true, label, onPress })
      : el.Markdown({ key, text: `[${label}](${href})`, pressableLinks: [href], onLinkPress: () => onPress() })
  return el.Box({
    key: `${key}-chip`,
    backgroundColor: CHIP_BG,
    paddingX: 'xs',
    hover: { backgroundColor: CHIP_HOVER_BG },
    children: [inner],
  } as BoxProps) as RenderElement
}

// A spacing step, sized by the app on desktop; on the terminal its cell count (xs and sm are 1 across),
// because older engines refuse step names and would drop the whole band.
// 'tight' is half a cell between chips, less space than the app's xs.
export const space = (surface: string, step: 'xs' | 'sm' | 'tight') => (surface === 'terminal' ? 1 : step === 'tight' ? 0.5 : step)

// ---------- hooks ----------

export const register: Register = on => {
  // The prompt being answered: dollars at submit, tokens summed over every turn
  // (main and subagents) until the main loop's turn completes.
  let pending: Spend | null = null
  // When the main thread's latest request to the model went out (each request refreshes the cache).
  let lastStepAt = 0

  // A compaction rewrites the conversation, so the old cache is no longer the one the next turn reads.
  on('session.compact', async ($, e, next) => {
    if ((await read($, warmUntil)) !== null) await stopWarm($, 'the chat was compacted')

    return next(e)
  })

  on('session.start', async ($, e, next) => {
    await $.command.register({
      name: 'usage-bar',
      description: 'Show or hide the usage bar above the prompt',
    })
    const usage = await $.session.usage()
    const current = await $.session.model()
    await update($, windows, () => toWindows(usage.rateLimits, usage.context))
    await update($, model, () => current)
    await update($, session, s => ({ ...s, usd: usage.cost?.usd }))
    $.clock.every(60000, () => {
      void update($, tick, n => n + 1)
    })
    $.clock.every(BOX_CHECK_MS, () => {
      void checkBox($)
    })
    // The plan is kept by the host but the timer is not: after a reload, plan the next wake-up again.
    if ((await read($, warmUntil)) !== null) await scheduleWarm($)

    return next(e)
  })

  on('session.measure', async ($, e, next) => {
    await update($, windows, () => toWindows(e.rateLimits, e.context))

    return next(e)
  })

  on('prompt.edit', async ($, e, next) => {
    const box = await next(e)
    // Dictation and paste arrive here too, as one edit of many characters, and must not be labelled
    // '(typing)'. One ordinary keystroke inserts one character, so the size decides (IME input,
    // autocomplete or a snippet can rarely insert more and then reads as a fill):
    // a paste can carry a key (Ctrl+V) and still be a paste.
    const bulk = (e.inputText ?? '').length >= BULK_CHARS
    lastBoxText = box.text
    await showDraftPick($, box.text, bulk ? 'fill' : 'typing')

    return box
  })

  // Text dropped into the box in one go (a plugin's fill; possibly dictation, NOT verified).
  on('prompt.fill', async ($, e, next) => {
    const done = await next(e)
    await showDraftPick($, e.text, 'fill')

    return done
  })

  on('prompt.submit', async ($, e, next) => {
    // A slash command is not a prompt: it must not replace the suggestion, end keep warm or open a spend
    // entry.
    if (e.text.trimStart().startsWith('/')) return next(e)
    // A new message must NOT end keep warm; only Stop, its end time, a compaction, a failed ping or a
    // cold cache does.
    // Only an old "stopped" note is cleared; turn.complete re-plans the pings from the refreshed cache.
    if ((await read($, warmUntil)) === null && (await read($, warmNote)) !== '') await update($, warmNote, () => '')
    // "Until I stop": a message resets the 24-hour idle cap.
    if ((await read($, warmUntil)) !== null && (await read($, warmForever))) {
      const sentAt = await $.clock.now()
      await update($, warmUntil, () => sentAt + WARM_IDLE_CAP_MIN * MIN_MS)
    }
    const picked = recommend(e.text)
    // A short reply keeps the last pick; say so, so the reason never reads as being about "yes".
    await update($, rec, old => (picked !== null ? picked : old === null ? null : carried(old)))
    await update($, recSource, () => 'sent')
    if (pending === null) {
      const usage = await $.session.usage()
      pending = { usd: usage.cost?.usd, tokens: 0, cached: 0 }
    }

    return next(e)
  })

  on('turn.complete', async ($, e, next) => {
    const done = await next(e)
    const u = e.usage
    if (u) {
      const tokens = sumTokens(u)
      await update($, session, s => ({ ...s, tokens: s.tokens + tokens, cached: s.cached + u.cache_read_input_tokens }))
      if (pending) pending = { ...pending, tokens: pending.tokens + tokens, cached: pending.cached + u.cache_read_input_tokens }
    }
    if (e.agentId) return done

    const now = await $.clock.now()
    const usage = await $.session.usage()
    const current = await $.session.model()
    const usdNow = usage.cost?.usd
    // session.measure fires only when a whole unit moves, so the context figure can freeze for turns at a
    // time. Refresh it after every main-thread turn.
    await update($, windows, () => toWindows(usage.rateLimits, usage.context))
    // The cache was last refreshed when the turn's last request went out, not when the reply finished.
    await update($, lastReply, () => (lastStepAt > 0 && now - lastStepAt <= e.durationMs ? lastStepAt : now))
    await update($, model, () => current)
    if ((await read($, warmUntil)) !== null) await scheduleWarm($)
    await update($, session, s => ({ ...s, usd: usdNow }))
    if (pending) {
      const p = pending
      const spent = usdNow !== undefined && p.usd !== undefined ? usdNow - p.usd : undefined
      await update($, last, () => ({ usd: spent, tokens: p.tokens, cached: p.cached }))
      pending = null
    }

    return done
  })

  // A streaming hook, so an async generator. It only notes when each main-thread request goes out and
  // passes the request through exactly as sent: the bar suggests, it never switches anything.
  on('turn.step', async function* ($, e, next) {
    if (e.agentId) return yield* next(e)
    lastStepAt = await $.clock.now()
    // Every request refreshes the cache, so a long turn keeps the cold time (and any keep-warm plan) current.
    await update($, lastReply, () => lastStepAt)
    return yield* next(e)
  })

  on('command.run', { command: 'usage-bar' }, async $ => {
    const willHide = !(await read($, isHidden))
    await update($, isHidden, () => willHide)

    return { text: willHide ? 'Usage bar hidden.' : 'Usage bar shown.' }
  })

  // ---------- drawing: one line, words only; warnings light up, the rest dims ----------

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    const w = await read($, windows)
    const r = await read($, rec)
    const replied = await read($, lastReply)
    const current = await read($, model)
    const s = await read($, session)
    const l = await read($, last)
    const wUntil = await read($, warmUntil)
    const wPresses = await read($, warmPresses)
    const wPings = await read($, warmPings)
    const wNote = await read($, warmNote)
    const wForever = await read($, warmForever)
    const src = await read($, recSource)
    await read($, tick)
    const hasLimits = Boolean(w.five || w.week || w.ctx !== undefined)

    if (e.props.hasSurvey) {
      return next(e)
    }

    // The band holds ONE tree, so draw what the plugins beneath drew (output-tray's Files row, for one) under the bar.
    const below = await next(e)
    const el = $.ui.resolve(e)
    const { Box, Text } = el
    // Nothing to measure yet, or the bar hidden (/usage-bar): only what the mods beneath drew.
    if ((!hasLimits && !r) || (await read($, isHidden))) {
      return below
    }

    const now = await $.clock.now()
    const cacheLeft = replied === null ? null : CACHE_TTL_MIN - Math.floor((now - replied) / 60000)

    const segs = buildSegs(w, replied, l, s, now)

    const drawSeg = (x: Seg) => {
      if (x.level !== 'ok') {
        return (
          <Text key={x.key} bold color={x.level === 'crit' ? 'red' : 'yellow'}>
            {`${x.label} ${x.value}${x.warnNote ? `${DOT}${x.warnNote}` : ''}`}
          </Text>
        )
      }
      return (
        <Text key={x.key}>
          <Text color={LABEL}>{`${x.label} `}</Text>
          <Text bold>{x.value}</Text>
          {x.note ? <Text color={LABEL}>{` ${x.note}`}</Text> : null}
          {x.money ? <Text color={LABEL}>{` ${x.money}`}</Text> : null}
        </Text>
      )
    }

    const isSwitch = r !== null && current !== '' && family(r.model) !== family(current)
    const warm = cacheLeft !== null && cacheLeft > 0
    const big = (w.ctxTokens ?? 0) >= 100000
    // No reply seen yet (a resumed chat): the cache may still be warm, so a big chat says "may".
    const reread = tok(w.ctxTokens ?? 0)
    const switchTip = !big ? 'a switch is cheap now' : replied === null ? `a switch may re-read ${reread}` : warm ? `stay put, a switch re-reads ${reread}` : 'a switch is cheap now'
    const tip = !r || current === '' ? '' : isSwitch ? switchTip : 'right model already'
    // Keep warm: the exact clock time it stays warm until, and every ping it takes (sent + still planned).
    const coldNow = replied === null ? null : replied + CACHE_TTL_MIN * MIN_MS
    const plannedPings = wUntil !== null && coldNow !== null ? wPings + pingsToCover(coldNow, wUntil) : 0
    const canWarm = warm
    const why = r ? `${r.why}${tip ? `; tip: ${tip}` : ''}` : ''

    // Buttons sit beside the segment they act on: Wrap up & push, Compact and
    // Handoff beside context, the keep-warm buttons beside the cache time. Each segment and its buttons are
    // one block centered on the line, so a button never gets stranded on a line of its own.
    const ctxButtons = [
      chip(el, e.surface, 'wrap-up', 'Wrap up & push', () => wrapUpNow($, e.props.isWorking)),
      chip(el, e.surface, 'compact', 'Compact', () => compactNow($, e.props.isWorking)),
      chip(el, e.surface, 'handoff', 'Handoff', () => handoffNow($)),
    ] as RenderElement[]
    const warmButtons = [
      canWarm && !wForever && wPresses < WARM_MAX_PRESSES ? chip(el, e.surface, 'warm-add', `Keep warm +${WARM_STEP_LABEL}`, () => pressWarm($)) : null,
      canWarm && !wForever ? chip(el, e.surface, 'warm-forever', 'Until I stop', () => pressForever($)) : null,
      wUntil !== null ? chip(el, e.surface, 'warm-stop', 'Stop', () => stopWarm($, '')) : null,
    ].filter((b): b is RenderElement => b !== null)
    // A segment glued to what sits beside it: one block that wraps as a whole, centered on the line.
    const glue = (key: string, kids: RenderElement[]) => (
      <Box key={key} flexDirection="row" alignItems="center" gap={space(e.surface, 'tight')}>{kids}</Box>
    ) as RenderElement

    const numbers = (
      <Box key="bar" flexDirection="row" flexWrap="wrap" alignItems="center">
        {segs.flatMap((x, i) => {
          const seg = (
            <Text key={`s-${x.key}`}>
              {i > 0 ? <Text dimColor>{SEP}</Text> : null}
              {drawSeg(x)}
            </Text>
          ) as RenderElement
          const parts: RenderElement[] = [seg]
          if (x.key === 'cache') {
            if (wUntil !== null && wForever) {
              parts.push(
                <Text key="warm">
                  <Text color={LABEL}>{`${DOT}warm `}</Text>
                  <Text bold color="green">until you stop</Text>
                  <Text color={LABEL}>{`${DOT}${wPings} ${wPings === 1 ? 'ping' : 'pings'} so far${DOT}off after ${WARM_IDLE_CAP_MIN / 60}h idle`}</Text>
                </Text>,
              )
            } else if (wUntil !== null) {
              parts.push(
                <Text key="warm">
                  <Text color={LABEL}>{`${DOT}warm until `}</Text>
                  <Text bold color="green">{clockTime(wUntil)}</Text>
                  <Text color={LABEL}>{`${DOT}${plannedPings} ${plannedPings === 1 ? 'ping' : 'pings'}${DOT}${hoursText(wPresses * WARM_STEP_MIN)}/${hoursText(WARM_MAX_PRESSES * WARM_STEP_MIN)}h`}</Text>
                </Text>,
              )
            } else if (wNote) {
              parts.push(<Text key="warm-stopped" bold color="yellow">{`${DOT}keep warm stopped: ${wNote}`}</Text>)
            }
            return warmButtons.length ? [glue('g-cache', [...parts, ...warmButtons])] : parts
          }
          if (x.key === 'ctx') return [glue('g-ctx', [seg, ...ctxButtons])]
          return parts
        })}
        {r ? (
          <Text key="suggest">
            <Text dimColor>{SEP}</Text>
            <Text color={LABEL}>{src === 'typing' ? 'suggest (typing) ' : src === 'fill' ? 'suggest (dictation/paste) ' : src === 'sent' ? 'suggest (last prompt) ' : 'suggest '}</Text>
            <Text bold color="cyan">{`${r.model}, effort ${r.effort}`}</Text>
            <Text color={LABEL}>{` (${why})`}</Text>
          </Text>
        ) : null}
      </Box>
    )

    // Numbers on top, then whatever the mods beneath drew (output-tray's Files row, for one).
    return <Box flexDirection="column">{numbers}{below}</Box>
  })
}
