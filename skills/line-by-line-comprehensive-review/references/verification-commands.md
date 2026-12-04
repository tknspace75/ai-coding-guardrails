# 6. Verification commands by language

Moved from `line-by-line-comprehensive-review/SKILL.md` (Anthropic skill best practices: keep
SKILL.md under 500 lines; load detail when the step needs it). SKILL.md says when to read this.


Always run a syntax-level check after edits, BEFORE the line-by-line
audit. If the file doesn't even parse, fix that first.

```bash
# TypeScript / JavaScript
# --no-install: use the project's own copy; never fetch an unpinned package from the registry
npx --no-install tsc --noEmit          # type-check the whole project
npx --no-install eslint <file>         # lint just your edits

# Python
python -m py_compile <file>            # quick syntax-only check (Windows: python, never python3)
python -m mypy <file> --strict         # type-check if mypy is set up

# Go
go vet ./...
go build ./...

# Rust
cargo check

# Generic
git diff --check            # whitespace / merge-marker issues
```

If type-check / lint / compile fails, fix BEFORE doing the line-by-line
audit. No point auditing semantics if syntax is broken.

### 6.5 Build verification for routing / Suspense / dynamic imports

For Next.js, Remix, SvelteKit, Nuxt, or any SSR framework with prerender
and client-bailout semantics: run the FULL production build locally when
your diff touches any of:

- Navigation hooks (`useSearchParams`, `usePathname`, `useRouter`, etc.)
- Dynamic imports / lazy components
- Suspense boundaries
- Server-component / client-component boundaries
- Route-level metadata exports
- Middleware

```bash
npx --no-install next build          # Next.js (project's own copy only)
npm run build           # generic
```

Type-check + lint do NOT catch CSR-bailout errors, missing-Suspense
prerender errors, or middleware bundle-size violations. Only the full
build does. Skipping this step can ship production 500s on routes
that work locally in dev.
