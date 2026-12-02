# FOXGEN Store-এ প্রয়োগ করার ডেলিভারি সংশোধন

এই চ্যাটে CRM সংশোধন হয়েছে। FOXGEN Store-এর কপি শুধু পড়া যায়; নিচের কাজগুলো **FOXGEN Store-এর নিজস্ব চ্যাটে** প্রয়োগ করতে হবে।

## Store চ্যাটে এই নির্দেশ দিন

Telegram অর্ডারে delivery recipient হিসেবে buyer email বাধ্যতামূলক রাখবে না; ঠিক অর্ডারের Telegram chat-এ CRM-এর account credentials পাঠাবে। Website email delivery অপরিবর্তিত রাখবে। Product activation-এর জন্য ব্যক্তিগত buyer email সত্যিই প্রয়োজন হলে সেটি delivery recipient নয়—আলাদা স্পষ্ট product requirement হিসেবে রাখবে, এবং credential-based Telegram delivery আটকে দেবে না।

1. `src/lib/shop-fulfillment.ts`-এর `needsDeliveryEmail` এবং `src/lib/shop.server.ts`-এর `orderRequiresEmail`-এ Telegram channel আলাদা করো। Product snapshot-এর `requires_buyer_email` যেন Telegram credential delivery-কে email delivery-তে পরিণত না করে। শুধু Telegram ID থাকার কারণে website email requirement বন্ধ করবে না।
2. `submitPayment`-এ Telegram screenshot + transaction reference যাচাই করে সরাসরি `under_review`; unpaid অবস্থায় কখনো `confirmed_at` বা `stock_consumed` বসাবে না। Telegram wallet checkout-এর বর্তমান SQL helpers-ও পরীক্ষা করো: verified wallet debit হলে `awaiting_fulfillment`, email অপেক্ষা নয়।
3. আগে আটকে থাকা `awaiting_email` Telegram অর্ডারও ঠিক করো। Unconfirmed proof-bearing order-কে locked `shop_transition_order` দিয়ে `under_review` করো, তারপর একই locked approval/stock-consumption পথ ব্যবহার করো। Confirmed order শুধু `awaiting_fulfillment`-এ যাবে। সব awaiting_email অর্ডার bulk delivered করবে না, website order বদলাবে না, unpaid order approve করবে না।
4. `crm-action-policy.ts`, `shop-actions.server.ts` এবং `shop-crm-actions.server.ts`-এ একই নীতি। `approveAndDeliver` approval-এর পরে fresh order re-read করবে—আগের snapshot দিয়ে transition করবে না। Already confirmed কিন্তু stock_consumed=false হলে পুনরায় charge করার বদলে state consistency যাচাই করবে।
5. Account email/password শুধু fulfillment credentials; delivery target হবে exact order-এর Telegram chat। Website-এর ক্ষেত্রে verified account link ছাড়া অন্য Telegram ID ব্যবহার করবে না।
6. `onceForRequest` এবং delivery jobs/locks অক্ষত রাখো: retry same Idempotency-Key, sent channel skip, failed channel retry; parallel presses যেন stock/wallet/message দ্বিগুণ না করে। Fulfillment write, state transition এবং delivery-result persistence-এর প্রতিটি error পরীক্ষা করো।
7. Telegram send সফল হওয়ার প্রমাণ ছাড়া delivered নয়। Failed delivery-এর পরে source state awaiting_fulfillment থাকবে; CRM-কে `{ok:false,error:"DELIVERY_FAILED",code:"DELIVERY_FAILED",delivery:{telegram:...}}` ফেরত দাও। Success-এ `{ok:true,delivery:{telegram:"sent"}}`। Buyer email নয়, bot blocked হলে সঠিক কারণ দেখাও।
8. Successful Telegram credential message-এ **Thank you for choosing Foxy AI Hub! Enjoy your purchase.** একবারই থাকবে। Rejection-এ কারণ Telegram-এ; website order-এ email/account notice-এর ফলও যাচাই করে ফেরত দাও।
9. Store outbox দিয়ে updated source version CRM-এ পাঠাও; CRM cache সরাসরি edit করবে না। Secrets/logs-এ delivery password বা response body রাখবে না।

## যাচাই

- Telegram product requires_buyer_email=true + no recipient email + valid proof: review → owner approval → exact chat delivery.
- Existing unconfirmed awaiting_email: approval consumes stock once; confirmed awaiting_email: no second payment/stock consumption.
- Website email path unchanged; no payment proof/unpaid/terminal orders rejected.
- Telegram blocked/send timeout/failed persistence: no false delivered; same request retry does not duplicate sent channels.
- Concurrent requests: one approval and one delivery per channel; real outcome synced back to CRM.
- Phone: proof opens once, credentials retained after failure, cleared after success; thank-you reaches authorized test customer.

প্রথমে automated tests, তারপর অনুমোদিত test order-এ বাস্তব delivery; কোনো বাস্তব customer order অনুমতি ছাড়া approve/reject করবে না।
