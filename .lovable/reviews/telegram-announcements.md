# Store handoff: Telegram bot announcements

The CRM Announcements page is ready, but the Store owns `profiles`, Telegram credentials and message delivery. Add this action in the Store project; do not move bot credentials or audience data into the CRM.

## Endpoint and authorization

Extend the existing `POST /api/public/shop/v1/actions` handler. Keep the existing `SHOP_CRM_ACTION_KEY` verification before reading any profile or sending any message. Redirects must not be followed with this key.

```json
{
  "action": "broadcast_announcement",
  "message": "Owner announcement, 1–1000 characters",
  "dry_run": false
}
```

The existing `Idempotency-Key` UUID identifies one confirmed broadcast. A dry run is read-only and must never send, persist an announcement or consume an idempotency key.

## Dry-run response

Select Store `profiles` where `telegram_user_id IS NOT NULL`, excluding `blocked = true` and `promo_opt_out = true`. Deduplicate Telegram user IDs. Return only counts, never profile rows:

```json
{
  "ok": true,
  "eligible_count": 245,
  "blocked_count": 12,
  "opted_out_count": 4
}
```

## Confirmed broadcast

For `dry_run` absent or false:

1. Validate trimmed message length 1–1000 and require a UUID idempotency key.
2. Re-select the same eligible Store audience at execution time; never accept recipient IDs from the CRM.
3. Persist one Store-owned broadcast/job keyed by the idempotency UUID. Repeating the same key must return the original job/result and must never enqueue another broadcast. Reject reuse with a different message.
4. Send plain-text Telegram messages through the Store bot. Keep Telegram HTML/Markdown parsing off so owner text cannot break formatting.
5. Use durable per-recipient jobs/results and Telegram-safe pacing. Handle Telegram 429 `retry_after`; do not hot-loop or create duplicate jobs. A user blocked/deactivated response increments blocked; opted-out and already-blocked recipients are skipped; other permanent failures increment failed.
6. Return final counts in the exact shape below. If work is still running, return `REQUEST_IN_PROGRESS`; the CRM retries the same request ID from history rather than starting another announcement.

```json
{
  "ok": true,
  "eligible_count": 260,
  "sent_count": 245,
  "blocked_count": 12,
  "failed_count": 3
}
```

Use the existing real Store error envelope for authorization/validation failures. Never return bot tokens, Telegram responses, usernames, profile IDs or recipient lists to the CRM. The CRM stores only message text, timestamps, aggregate counts and request ID, then enforces one successful announcement per rolling 24 hours.

## Verification

Test dry run with no sends, blocked/opted-out exclusions, duplicate Telegram IDs, duplicate idempotency keys, 429 retries, permanent failures and final count readback. Only after those tests, obtain explicit owner approval before one real broadcast.
