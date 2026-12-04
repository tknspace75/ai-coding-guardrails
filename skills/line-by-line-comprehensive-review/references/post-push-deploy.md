# 9.5 Post-push deploy verification

Moved from `line-by-line-comprehensive-review/SKILL.md` (Anthropic skill best practices: keep
SKILL.md under 500 lines; load detail when the step needs it). SKILL.md says when to read this.


`git push` succeeding ≠ deploy succeeding. If your commit touches any of:

- `vercel.json` / `netlify.toml` / cloud-platform config
- Cron schedules
- Environment variables required at build time
- Build config / bundler config
- Middleware / edge functions
- Routes that import large dependencies

…then on the NEXT turn after pushing, run the platform's status check:

```bash
vercel ls                # Vercel
netlify status           # Netlify
flyctl status            # Fly.io
```

Verify the new deploy is `Ready` AND newer than your commit timestamp.

Known rejection patterns (limits differ by plan and change over time; check
the platform's current limits page):
- **Free tiers** can reject some cron schedules (for example sub-daily ones),
  oversized bundles, or oversized edge functions. The push succeeds; the
  deploy fails or never goes live. User gets 404 on the new route and you
  blame cache.
- **Function timeouts** are capped per plan; a job that runs past the cap is
  cut off.

NEVER follow `git push origin master` with `vercel --prod` (or platform
equivalent). That triggers a duplicate production build and wastes a
deploy slot. The platform's GitHub integration handles the deploy.
