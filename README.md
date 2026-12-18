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
| `DELETE /v1/account` | Deletes everything for the account, and sends one goodbye. |
| `GET /v1/me`, `PATCH /v1/me` `{displayName?, prefs?, timezone?}` | The profile: unique username, optional display name, preferences, time zone. |
| `GET /v1/devices`, `DELETE /v1/devices/:id`, `POST /v1/signout-all` | See and sign out devices. |
| `POST /v1/email/change` `{email}`, `POST /v1/email/verify` `{code}` | Change the address: a code goes to the new one; the old one gets an undo link for 7 days. |
| `GET /v1/export` | Everything held about the account, as JSON. |
| `GET`/`POST /v1/unsubscribe`, `/v1/revert`, `/v1/secure` `?t=` | The pages that links in emails open. A GET only shows a page; the button on it does the work, because mail scanners open links. |

## Email

Every email except the sign-in code is written to the `outbox` table first and sent after, by `dispatch` (`src/outbox.ts`).
The `*/5 * * * *` cron runs the planner (`src/planner.ts`) and then the dispatcher; a request also flushes what it just wrote.

| Email | Sent when | Can be switched off |
| --- | --- | --- |
| Sign-in code, new-email code | Asked for, synchronously | no |
| Welcome | A minute after the first sign-in | no |
| New-device sign-in | A device with a browser/OS label not seen on the account | no |
| Email changed (to the old address, with undo) | After a verified change | no |
| Signed out everywhere, account deleted | After either | no |
| Practice reminder | The learner's own time and days, skipped if they practised today | yes |
| Weekly summary | Sunday 6pm in the learner's time zone, if they ever played | yes |
| Milestone | A round number of missions (10, 25, 50, 100, 150, 200) or a finished stage | yes |
| Come back | After 7 and 21 quiet days, between 9am and 8pm local, then none until they return | yes |

Learning emails carry `List-Unsubscribe` and one-click `List-Unsubscribe-Post`, and are capped at 1 a day and 4 a week for
reminders and come-back notes together. Sending is retried with doubling waits (6 tries); `E_DAILY_LIMIT_EXCEEDED` and
`E_RATE_LIMIT_EXCEEDED` put everything back untouched for later; `E_RECIPIENT_SUPPRESSED` pauses learning email for that
account. Sent rows are emptied at once and removed after 14 days. Templates are in `src/email/`: content is written once as
blocks and drawn as both HTML and plain text. The app hosts the images at `/email/*.png`.

## Work on it

```sh
bun install
bun test                 # the worker's own SQL runs on a real in-memory SQLite, with a fake mailer
bun run check            # types
bun run dev              # http://localhost:8787, codes print to the console; GET /dev/code?email=... returns the latest
                         # to try the bot check locally: TURNSTILE_SECRET=1x0000000000000000000000000000000AA bun run dev,
                         # and build the app with VITE_TURNSTILE_KEY=1x00000000000000000000AA (Cloudflare's always-pass test keys)
```

To try it with the app: in the Velosiren folder, `VITE_SYNC_URL=http://localhost:8787 bun run build && bun run preview --port 4173`.

`src/merge.ts`, `src/progress.ts` and `tests/merge.test.ts` are copies of the app's `src/lib/merge.ts`, the types in
`src/lib/memory.ts` and `tests/merge.test.ts`. Change them in both places.

## Deploy

Already done once. To change it:

```sh
bun run deploy           # wrangler deploy
bun run schema           # applies new files in migrations/, once each, in order
bun x wrangler secret put KEY            # the key that hashes codes and addresses; changing it signs nobody out but voids codes in flight
bun x wrangler secret put TURNSTILE_SECRET   # the bot check is ON (widget "Velosiren sign-in", site key in the app's render.yaml)
bun x wrangler tail      # live logs. Only the reason a mail failed is logged, never an address.
```
