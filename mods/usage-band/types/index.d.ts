export type Win = { pct: number; resetsAt?: string }
export type Windows = { five?: Win; week?: Win; ctx?: number; ctxTokens?: number }
export type Rec = { model: string; effort: string; why: string }
export type Spend = { usd?: number; tokens: number; cached: number }

declare module 'claude-code' {
  interface PluginState {
    'usage-band': {
      windows: Windows
      tick: number
      isHidden: boolean
      rec: Rec | null
      recSource: '' | 'typing' | 'fill' | 'sent'
      lastReply: number | null
      model: string
      session: Spend
      last: Spend | null
      // Keep-warm state. Pings are opt-in: none go out until the user presses a keep-warm button.
      // Each ping is one billed model request. Presses are capped (WARM_MAX_PRESSES), and "Until I
      // stop" (warmForever) ends on Stop, a compaction, a failed ping, the cache going cold or 24 hours
      // with no message from the user (see hooks/register.tsx).
      warmUntil: number | null
      warmPresses: number
      warmPings: number
      warmNote: string
      warmForever: boolean
    }
  }
}
