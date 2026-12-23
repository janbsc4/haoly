# Study reminders

Learners can opt in to a daily or weekly reminder at an hour they choose on their own clock, 19:00 unless they pick another. The Léi Worker stores one row per browser subscription and sends a Web Push message when it is due. Reminders work for guests and signed-in learners, never need a verified email, and are off until the learner turns them on.

## Why Web Push from the Worker, not Firebase Cloud Messaging

* Both deliver through the same browser push services. Cloud Messaging adds its own browser SDK and a second vendor that holds a token for every learner; standard Web Push needs neither.
* The Worker already runs on a schedule-capable platform with Durable Object storage, so the sender is a small module here, not a new service.
* Sending needs only WebCrypto and the existing `jose` dependency: `worker/src/webPush.ts` implements message encryption (RFC 8291, aes128gcm per RFC 8188) and VAPID (RFC 8292). A test encrypts the RFC 8291 Appendix A example and requires the exact published bytes.

## Contract

`shared/reminders.ts` defines the bodies. Every route except `GET /reminders/contract` requires the exact `Origin` the Worker allows (`ALLOWED_ORIGIN`); `DELETE /reminders/account` also accepts a request without one, which is what the Mac app sends. The routes answer CORS preflight for `PUT, DELETE, POST`, and limit bodies to 8 KiB.

| Request | Behaviour |
| --- | --- |
| `PUT /reminders` | Creates or replaces a subscription by endpoint. `204`. An optional Firebase bearer token links the device to the account; an invalid token is `401`. The optional `hour` (a whole hour, 0 to 23) sets the local time; without it the stored hour is kept, or 19 for a new device, so versions of the app cached before the hour existed keep working. |
| `DELETE /reminders` | Removes the subscription with that endpoint. `204`, also when nothing was stored. |
| `DELETE /reminders/account` | Requires a valid Firebase bearer token. Removes every device linked to that account. `204`. |
| `POST /reminders/test` | Sends a notification now to a stored device, by endpoint. `200` with `{ "nextReminderAt": ms }` once the push service took it, `502` when it refused or did not answer, `404` when the endpoint is not stored. Counts against the per-network daily limit. |
| `GET /reminders/contract` | `{ "version": n }`, the `REMINDERS_CONTRACT_VERSION` this Worker accepts. Needs no `Origin`. |

Errors are `{ "error": { "code": ... } }` with `invalid-argument` (400), `unauthenticated` (401), `permission-denied` (403), `not-found` (404), `resource-exhausted` (429, per-network limit), `push-refused` (502), or `unavailable` (503, also when the global subscription cap is reached).

`PUT` rejects an endpoint unless it is `https`, on the default port, without credentials, and on a known push service: `fcm.googleapis.com`, `jmt17.google.com`, `*.push.services.mozilla.com`, `*.push.apple.com`, or `*.notify.windows.com`, matched on dot boundaries. Some Chrome builds hand out `jmt17.google.com` instead of `fcm.googleapis.com`, so that one exact host is allowed; `*.google.com` is not. The time zone must be an IANA name. The keys must be a real P-256 point and a 16 byte secret. The Worker never follows redirects when sending.

## Schedule

`worker/src/reminderSchedule.ts` computes everything with `Intl`, so daylight saving, half and quarter hour zones, the date line, and zones without daylight saving need no tables.

Each row keeps its own hour, whole hours from 0 to 23, chosen in the reminder settings dialog. 19:00 is the default.

* Daily: the first reminder is on the day of opting in when the chosen hour is still ahead, otherwise the next local day.
* Weekly: the same local weekday as opting in. The first one is that same day when the hour is still ahead, otherwise seven days later.
* An hour the clocks skip (spring forward) sends at the first instant after it; an hour that repeats (fall back) sends on its first pass.
* Changing the frequency starts a new schedule. A `PUT` with the same settings, which the app sends to refresh a subscription, keeps the existing time. A new time zone on its own recomputes the next reminder at the stored hour on the stored weekday. A new hour, with or without a new zone, moves the scheduled reminder to that hour on the date it was scheduled for if that is still ahead, otherwise to its next occurrence; it never moves to an earlier date, so changing the time cannot add a second reminder on a day that already had one. A learner who opts in after the hour and then picks a later one therefore still starts on the next day.
* The app sends one `PUT` per confirmed change: the dialog's time picker only sends when the learner presses Save, because every write counts against the per-network daily limit.
* A device that signs out and sends a guest `PUT` loses its account link; the next write replaces the owner.

## Sending

A Cron Trigger runs every five minutes and `scheduled()` hands over to the `StudyReminders` Durable Object. It sends at most 40 due reminders per run, because the free plan allows 50 subrequests per invocation. That is 480 an hour, or 1,440 within the three hour grace window, so the default `REMINDERS_MAX_SUBSCRIPTIONS` of 1000 is delivered even if every learner shares one time zone.

* The next send time is stored before the network call. A repeated or overlapping run can therefore skip a reminder but never send one twice.
* A reminder more than three hours overdue is advanced without sending, so an outage never causes a push in the middle of the night.
* `404` and `410` delete the subscription. The browser confirms its registration every three days of use, so a device dropped by mistake comes back. Any other failure keeps it for its next occurrence. One failing endpoint does not stop the batch, and each send times out after eight seconds.
* Messages carry `TTL: 14400`, `Urgency: normal`, and one `Topic`, so an undelivered reminder is replaced by the next.
* Choosing a frequency also sends a test notification through `POST /reminders/test`. The confirmation then names the day of the first reminder. If the push service refuses the test, the app removes the device and says reminders are off, because every later reminder would be lost the same way. A test that fails for another reason (no connection, daily limit) leaves reminders on.

## Finding out why a reminder did not arrive

The Worker logs one JSON line per problem and one per run that had something due. In the Cloudflare dashboard they are under the Worker's Logs; `npx wrangler tail --config worker/wrangler.jsonc` shows them live.

| Line | Meaning |
| --- | --- |
| `reminders-run` | How many reminders were `sent`, `skipped` (over three hours late), `removed` (device gone) and `failed`. |
| `push-refused` | The push service answered with this `status`. Apple also gives a `reason`, listed in [its documentation](https://developer.apple.com/documentation/usernotifications/sending-web-push-notifications-in-web-apps-and-browsers). |
| `push-failed` | No answer. `DataError` means `VAPID_PRIVATE_KEY` does not belong to `VAPID_PUBLIC_KEY`; `TimeoutError` means the service took over eight seconds. |

Lines name the push service's host, never the endpoint, and Cloudflare's own log of each request stays off (`invocation_logs`). `tests/studyReminders.test.ts` guards both.

## What is stored

`StudyReminders` is one SQLite-backed Durable Object (migration `v2`). `CREATE TABLE IF NOT EXISTS` never changes a live table, so columns added later are listed in `ADDED_COLUMNS` in `worker/src/reminderStore.ts` and added on startup when missing; `hour` defaults to 19, so rows stored before it existed keep their time. Each row holds the endpoint (primary key), the two subscription keys, frequency, time zone, locale, the chosen hour, weekday for weekly reminders, the next send time (indexed), and an optional owner. The owner is an HMAC of the Firebase uid keyed from the VAPID private key with its own label, stored only when a valid token came with the `PUT`. Nothing else about the learner is stored.

Abuse limits use a keyed hash of `CF-Connecting-IP` (the raw address is never stored) with a daily count per network (`REMINDERS_NETWORK_DAILY_LIMIT`, default 20) and a cap on stored subscriptions (`REMINDERS_MAX_SUBSCRIPTIONS`). Old counters are purged on each write. Cancelling is never limited.

## Setup

Reminders are off until all of these are true: `REMINDERS_ENABLED` is `"true"`, `VAPID_PUBLIC_KEY` is set, and the `VAPID_PRIVATE_KEY` secret exists. Until then `PUT /reminders` answers 503, the cron does nothing, and cancelling and Léi keep working.

1. Generate the key pair. The private key (a raw 32 byte P-256 scalar, base64url) goes straight to wrangler and is never printed. The public key is printed to the terminal:

   ```sh
   node scripts/generate_vapid_keys.mjs - | npx wrangler secret put VAPID_PRIVATE_KEY --config worker/wrangler.jsonc
   ```

   Or write it to a new file with `node scripts/generate_vapid_keys.mjs <private-key-file>` (it refuses to overwrite and sets mode 0600). Keep it out of the repository.
2. Put the printed public key in `VAPID_PUBLIC_KEY` in `worker/wrangler.jsonc` and set the same value as the GitHub Actions variable `PUBLIC_REMINDERS_VAPID_KEY`, with `PUBLIC_REMINDERS_API_URL` pointing at the Worker's `/reminders` URL. The site hides reminders until both exist.
3. Set `REMINDERS_ENABLED` to `"true"` and deploy with `npm run deploy:chat`. The request schema rejects fields it does not know, so the Worker must be live before a site that sends a new one. Raise `REMINDERS_CONTRACT_VERSION` in `shared/reminders.ts` with any such field (`tests/remindersDeployment.test.ts` pins the fields to the version); the Pages deploy runs `npm run check:reminders:deployment` and stops while the live Worker serves an older version. Rotating the key invalidates every stored subscription; learners have to turn reminders off and on again.

To test locally, put `VAPID_PRIVATE_KEY` in the gitignored `worker/.dev.vars`, set the vars above, and run:

```sh
npx wrangler dev --config worker/wrangler.jsonc --test-scheduled
curl "http://localhost:8787/__scheduled?cron=*%2F5+*+*+*+*"
```

Nothing is due until the chosen hour, so local runs usually send nothing; the due logic is covered by `tests/reminderStore.test.ts`.
