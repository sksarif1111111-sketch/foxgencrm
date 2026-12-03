# Order rejection

- [x] Add reason and confirmation rejection on Today cards and quick sheets; fix review-state visibility on order details.
- [x] Test safeguards and phone owner confirmation/cancel without rejecting a customer order; 163 tests passed and no real rejection sent.
- [ ] Verify Store reason notifications (blocked: Store project unavailable here and no authorized test rejection).

# Telegram announcements

- [x] Remove CRM daily/minute cooldown and cross-request waiting gates while preserving per-request duplicate protection.
- [x] Replace CRM "queued" status display with direct global 24/7 "sending" status and support Store `status: "sending"` responses.
- [x] Verify 28 related tests and owner phone composer/confirmation/cancel: send enabled, no countdown, no overflow or runtime errors; no broadcast sent. Store still reports quiet hours active.
- [ ] Disable Store quiet hours and any Store cooldown; verify immediate real receipt (blocked: Store project not accessible from this workspace, no authorized live message).
- [x] Add owner-only Announcements navigation, 1000-character composer, Telegram preview, confirmation and responsive history.
- [x] Add durable announcement history; owner-initiated sends now have no CRM cooldown.
- [x] Call a Store-owned, idempotent broadcast action with dry-run audience counts and bounded aggregate results; never expose the bot token or audience rows to the CRM browser.
- [x] Test authorization, limits, payload/idempotency, result summaries and phone confirmation/cancel; all 158 tests passed and no live broadcast was sent.
- [x] Enable Store audience compatibility and queued response handling; no live broadcast sent during verification.

# Telegram delivery repair

- [x] Repair CRM delivery error handling, stable failed-delivery retries and payment review classification; owner FG-001069 verified at 390px through confirmation/cancel without delivery.
- [x] Document exact Store changes for Telegram email requirements, existing blocked orders, wallet checkout and safe delivery retries in .lovable/reviews/telegram-delivery-repair.md.
- [ ] Apply and verify Store changes (blocked: the referenced Store checkout is read-only; changes must run in its own chat).
- [ ] Verify real Telegram delivery (blocked: Store repair and an authorized test order are required).

# Foxy AI Hub phone app

- [x] Update visible branding and home-screen app metadata to Foxy AI Hub; retain the existing fox app icons and installation start URL.
- [x] Add phone installation controls and safe-area/touch-friendly navigation; preserve online owner-only operations.
- [x] Include the thank-you in combined Store delivery notes and native delivery messages, without a separate duplicate message.
- [x] Verify owner phone navigation, order/confirmation/cancel, one evidence card, offline field retention and layouts at 360/390/430/890/1280px; all 141 tests passed. Store name saved and read back through Settings. No real delivery sent.
- [ ] Verify actual Store delivery/thank-you receipt (blocked: the read-only health probe still returns HTTP 401 after updating the CRM action key; the Store must accept the same key, then an authorized delivery test is needed).

# CRM backend specification audit

- [x] Verify inbound sync authentication, request limits, strict validation, duplicate rejection, versioning and retry responses.
- [x] Verify read-copy/linking/filtering rules and reject secrets, delivery credentials or screenshot bytes in CRM persistence.
- [x] Verify owner-gated, idempotent outbound actions, real Store error mapping, redirect handling and temporary acknowledgements.
- [x] Verify private proof limits/caching, 15-second order polling, proof-only Web Push and health diagnostics/Test connection.
- [x] Verify 137 tests, clean types/build, and owner phone layouts at 390px without real customer side effects; unpaid attempts are hidden by default and the evidence route regression still passes.
- [ ] Live Store action-key acceptance (blocked: the read-only foxyaihub.com health probe returned HTTP 401; replace or align SHOP_CRM_ACTION_KEY on the Store/CRM before customer actions).

# Payment evidence duplication

- [x] Namespace all order-page sibling keys and audit the quick-delivery sheet (no collisions there).
- [x] Replace inline full-size evidence with a thumbnail and isolated blurred fullscreen dialog.
- [x] Verify 121 tests and a real-route regression with five changed source versions; owner order FG-001058 at 390px shows one card across five refreshes, a loaded private image, fullscreen zoom/reset, no overflow and no runtime or duplicate-key errors.

# Delivery email clarity

- [x] Highlight delivery emails on customer profiles, order details, Today cards and both Store order tables; show missing-email warnings.
- [x] Show exact order delivery destinations in confirmed Store actions; keep credential account_email separate and let Store resolve recipients from order_id.
- [x] Verify 118 tests, lint and clean build; owner phone flows at 390px verified real emails, missing-email warnings, profile history and both confirmation/cancel paths. No overflow at 430/983px; no real delivery sent.

# Phone Today screen

- [x] Add four tappable Today totals and focused lists with coupon/country order cards.
- [x] Reuse secure proof viewing and confirmed delivery in a one-tap phone sheet.
- [x] Leave an unavailable broadcast placeholder; integration skipped because the Store has no public stats endpoint, as requested.
- [x] Test Today rules (110 tests passed), lint changed files, and verify owner Today lists and confirmation/cancel at 390px; no overflow at 430, 768 and 1280px. No delivery was sent.

# New Store workflows

- [x] Connect customer search and new snapshot fields, durable CRM message receipts and private top-up proofs.
- [x] Add confirmed Store messaging, wallet adjustments and approve-and-deliver forms without persisting credentials.
- [x] Add oldest-first proof review countdowns and in-session new-order alerts.
- [x] Verify 98 tests, real owner order/Telegram ID/username/email/member search, confirmation/cancel flows, private top-up image/zoom, signed-out proof denial and layouts at 390, 430, 768, 1280 and 1600px.
- [x] Verify a real outgoing customer message on test account M-000009 (Telegram ID 8793093292, Telegram + Account only; Store returned sent for both, durable receipt saved and displayed in Messages sent after reload).
- [ ] Verify live combined delivery and wallet adjustment (blocked: no authorized test delivery or financial change; safeguards and Store payloads tested without side effects).
- [ ] Backfill existing review-order evidence/timestamp in Store (blocked: FG-001018 source has no proof_submitted_at and its private proof endpoint returns 404; no timestamp or evidence is invented in CRM).

# Store connection

- [x] Reconcile transaction references from exact-linked order payments and provide an order-specific Store proof repair handoff.
- [x] Verify 28 tests and current owner order readback, copied repair instructions and zero runtime errors; live proof endpoint is absent (404), existing Store admin proof endpoint rejects CRM authorization (401), and current expired website order has no submitted reference.
- [x] Make Home an order-first operations workspace with payment review and urgent delivery queues.
- [x] Add owner-protected payment-evidence viewer, safe fixed-endpoint download and Store setup instructions; preserve the bot webhook.
- [x] Store now exposes authorized order/top-up proof endpoints; verified a real owner-only top-up image and unauthorized 401 responses. Missing legacy review-order evidence is tracked above.
- [x] Verify 33 regression tests, owner Home with five real imported orders, detail navigation, unavailable proof sharing error, zero runtime errors and mobile layout without overflow.
- [x] Align imported marketplace order/payment/delivery states, keeping Store approval authoritative and native sales unchanged.
- [x] Add owner-only connection diagnostics and a copyable Store setup checklist; show exact-linked payment/refund history on orders.
- [x] Verify 42 compatibility/regression tests, copied setup instructions, signed-in real order/member navigation, awaiting-payment action guard and mobile layout; external live delivery remains blocked below.
- [x] Expand FoxGen customers into a member directory with wallet funding history; verify existing buyer and zero-order member pages on desktop/mobile, plus exact funding matches and snapshot balances in tests.
- [x] Add best-effort supplier catalogue pushes to the Store actions API; verify payload, key, continuation after rejection and successful local sync despite push failure in tests (53 tests passing).
- [x] Verify populated wallet funding history against live imported records (approved deposits read back in the matching member profile).
- [ ] Verify live supplier-to-Store catalogue push and unpublished Store review state (blocked: supplier responds “Reseller account is not active”; Store acceptance and review state require a successful supplier sync).
- [x] Correct the Store action secret name and clarify the existing Settings key control.
- [x] Add FoxGen customer profiles, exact buyer-order matching and order-to-profile links; verify owner views with a synced buyer and two orders on desktop/mobile.
- [x] Create authenticated inbound sync API and owner-managed credentials.
- [x] Show imported store records without supplier fulfillment.
- [x] Test authorization, imports, replay handling, and owner views (local signed-in flow verified; real-store flow awaits sender).
- [x] Confirm FoxGen sender imports are arriving (synced customer profiles and repeat orders read back in owner views).

# FoxGen order operations

- [x] Add separate owner-only order list/detail and Store actions.
- [x] Add shared delivery clock, Dashboard metrics and connection status.
- [x] Verify rules and authenticated empty list, Dashboard and Settings on desktop/mobile; keep native fulfillment unchanged. Action boundary tests use mocked Store responses.
- [ ] Verify live Store delivery (blocked: requires a Store order eligible for delivery and permission to notify its customer; populated order/customer navigation is verified).

# FOXGEN CRM redesign

- [x] Apply shared branding and navigation across CRM pages.
- [x] Improve the dashboard, Store order and member workspaces, and connection diagnostics without changing transaction rules.
- [x] Verify owner search, real Store order/member navigation, filters, wallet tabs, signed-out evidence denial and report date controls at 390, 430, 768, 903, 1280 and 1600 px.
- [ ] Independently managed product creation, duplication, publication and archiving are not supported by the native supplier cache; they require a separate catalogue ownership model so the supplier sync cannot overwrite them.
