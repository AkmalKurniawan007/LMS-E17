# Task3 local Sandbox adapter draft

No provider/browser/production acceptance. No deployment or SQL activation performed.

Server-only configuration names (supply locally through approved operator process; never paste credentials into reports):

- `MIDTRANS_SERVER_KEY`: Sandbox server credential, unchanged bytes, `SB-Mid-server-` prefix.
- `NEXT_PUBLIC_MIDTRANS_CLIENT_KEY`: matching Sandbox public credential, `SB-Mid-client-` prefix.
- `MIDTRANS_MERCHANT_ID`: nonsecret merchant identity matching operator-approved canonical account `merchant_code`.
- `MIDTRANS_GATEWAY_ACCOUNT_ID`: nonsecret canonical account UUID.
- `MIDTRANS_IS_PRODUCTION` and `NEXT_PUBLIC_MIDTRANS_IS_PRODUCTION`: absent or exact `false`. Every other supplied value rejected.
- Legacy `MIDTRANS_CLIENT_KEY`, if supplied, must equal public client key; never fallback.

`getMidtransCheckoutConfig(customEnv?)` issues frozen server-only configuration. `configIdentity` is `midtrans-sandbox-v2:` plus SHA256 of UTF-8 JSON array `['midtrans','sandbox',gatewayAccountId,merchantId,serverKey,clientKey]`. Array framing is unambiguous. This private fingerprint must equal SQL operator-approved `config_identity`; it is not proof of merchant credential ownership by itself. Rotation changes identity and fails old binding; retain approved old configuration securely for recovery under later operator policy. Never substitute changed keys or bypass SQL activation. No environment flag authorizes SQL new-attempt activation.

Transport pins Sandbox origins, rejects redirects, caps response at 65536 bytes and bounds fetch plus streaming body to 5000ms. One POST per valid `created_now=true` preparation invocation; adapter is not durable idempotency storage. Task4 must call only from exact canonical preparation authority and must never replay a prepared receipt. After invocation failure result is unknown; no retries. 404 does not mean no Snap session, cancellation or credit release.

Absolute blanket expiry uses explicit +0700 start time and floored minutes, minimum5min and local maximum24h; provider deadline never exceeds SQL expiry. Supported Snap methods restricted to card, selected bank VA/echannel, gopay/shopeepay/qris, and documented convenience-store equivalents. No DANA/BI SNAP candidate transport; unsupported observations review. Pending transaction ID is not pinned. Snap token never transaction ID.

Core API amount is documented IDR (`preflight/midtrans-official-status.txt`); omitted currency/merchant accepted only on authenticated pinned config with exact canonical binding. Present contradictions rejected. Omitted merchant normalizes to configured merchant, not callback identity. External extra JSON fields ignored. Signature verifies original string bytes for order/status code/gross only; transaction/fraud status remain unsigned. Inquiry is mandatory before money authority.

Internal parsers enforce exact v2 maps, expected binding, arithmetic/source/item relationships, conditional IDs and receipt states. PostgreSQL quote hash checked as opaque SHA256 plus exact expected comparisons; never recreated using JavaScript JSON serialization. Historical settlement/placement receipts are not current entitlement authority. DTO projection requires validated current read, explicit owner context from authenticated orchestration, and public client key for owner-only instructions. Review material/class fail closed; normal material expiry preserves `received` money state.

## Remaining unsafe boundaries

`fulfillPaidOrder` and legacy webhook/UI callers remain unchanged except creation/status fail closed. Legacy fulfillment still performs nontransactional direct writes, program-wide video access and role promotion. Old webhook still trusts unsigned state and may acknowledge errors. Task3 does not make these safe or enable checkout. Task4/5 must replace callers before removing legacy fulfillment. Legacy tests passing document retained behavior, not security acceptance.

Whole-session cancellation, lost-token recovery, rotation operations, real Sandbox lifecycle, authenticated browser, migration and production gates remain open. M1 collector deferred Task6; untouched.
