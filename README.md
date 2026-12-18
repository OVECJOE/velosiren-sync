# Velosiren sync

The server behind signing in to [Velosiren](../velosiren). It is a Cloudflare Worker with a D1 database. Learners sign in
with an emailed 6-digit code, and it keeps one copy of their progress so a phone and a laptop stay in step. It holds an
email address and a progress file, and nothing else. The SQL people type never reaches it.

Live at `https://api.velosiren.fyi`. The app talks to it when built with `VITE_SYNC_URL`.

## How it behaves

- **Sign in and sign up are one step.** Asking for a code never says whether the address has an account.
- **Codes** are 6 digits, last 10 minutes, die after 5 wrong tries, and are stored only as a keyed hash.
- **Asking is rationed:** 3 codes per address per 15 minutes, 8 per day, 15 per network per hour. Guessing is rationed too.
- **Devices** each get their own token, stored only as a hash. A device unused for a year is signed out.
- **Progress is merged, never overwritten** (`src/merge.ts`): what is solved on any device stays solved, and the newer copy
  of a skill wins. An empty device cannot wipe an account.
- **Delete my account** removes the address, devices and progress.
- Mail is sent from `signin@support.velosiren.fyi` with Cloudflare Email Sending (open beta).

| Call | Does |
| --- | --- |
| `POST /v1/code` `{email, turnstile?}` | Emails a code. |
| `POST /v1/verify` `{email, code}` | Trades the code for this device's token. |
| `GET /v1/progress` | The saved progress. |
| `PUT /v1/progress` `{progress}` | Merges this device's progress into the saved copy and answers with the result. |
| `POST /v1/signout` | Signs this device out. |
| `DELETE /v1/account` | Deletes everything for the account. |

## Work on it

```sh
bun install
bun test                 # the worker's own SQL runs on a real in-memory SQLite, with a fake mailer
bun run check            # types
bun run dev              # http://localhost:8787, codes print to the console; GET /dev/code?email=... returns the latest
```

To try it with the app: in the Velosiren folder, `VITE_SYNC_URL=http://localhost:8787 bun run build && bun run preview --port 4173`.

`src/merge.ts`, `src/progress.ts` and `tests/merge.test.ts` are copies of the app's `src/lib/merge.ts`, the types in
`src/lib/memory.ts` and `tests/merge.test.ts`. Change them in both places.

## Deploy

Already done once. To change it:

```sh
bun run deploy           # wrangler deploy
bun run schema           # only when schema.sql changes (every statement is safe to run again)
bun x wrangler secret put KEY            # the key that hashes codes and addresses; changing it signs nobody out but voids codes in flight
bun x wrangler secret put TURNSTILE_SECRET   # optional: ask for the bot check. Also set VITE_TURNSTILE_KEY in the app.
bun x wrangler tail      # live logs. Only the reason a mail failed is logged, never an address.
```
