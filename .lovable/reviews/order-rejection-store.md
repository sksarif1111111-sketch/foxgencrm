# Store rejection verification

CRM now exposes reason + confirmation rejection on Today, the quick-delivery sheet and order details. The existing owner-authorized action forwards `action: reject`, `order_id`, `reason`, with the same Idempotency-Key on retries. CRM never writes rejected status into imported records.

Store needs no change if its existing reject action already implements all of these:
- Accept canonical review statuses `under_review`, `payment_submitted` and legacy `awaiting_email` only when payment is unconfirmed and stock has not been consumed. Re-read and validate the order inside Store before rejection.
- Require a nonempty reason (maximum 500 characters) and durable idempotency; do not reject paid, fulfilled, delivered or terminal orders using the payment-rejection action. Paid cancellation/refund is a separate flow.
- Persist rejection and its reason, enqueue a reason-bearing notification to the Telegram customer's chat without requiring customer email; website orders notify the existing customer email/account channels.
- Return real notification outcomes; never claim sent before acknowledgment, and reuse durable delivery jobs for failed notifications.
- Sync the rejected status and explicit event timestamps back into the CRM.

Store code is not accessible in this workspace. No live customer order was rejected. Verify these rules in the Store project and obtain approval for a test order before sending a real rejection notification.