# Duitku Sandbox Integration Guide (QRIS + Virtual Account)

## 1. Overview & Scope Boundary

- **Module**: `src/lib/payments/duitku.server.ts`
- **Scope**: QRIS and Virtual Account (VA) channels ONLY.
- **Role**: Standalone server-only payment gateway adapter for Duitku API v2.
- **Integration Status**: **NOT INTEGRATED YET**.
  - No database tables modified.
  - No checkout UI wired.
  - No public webhook HTTP endpoint mounted.
  - No automated student enrollment or fulfillment grants attached.
  - Actual Duitku sandbox API, real merchant credentials, merchant project activation, public HTTPS callback receiver, and E2E browser flows have **NOT BEEN RUN**.
  - All automated tests (`tests/duitku-payment-adapter.test.cjs`) run purely in-memory via mock fetches and Node `crypto` test vectors.

---

## 2. Configuration & Environment Variables (Placeholders Only)

Adapter does not read `process.env` directly; the caller must supply validated configuration. Recommended application environment variable names:

| Variable Name | Type | Description / Sample Placeholder |
|---|---|---|
| `DUITKU_MERCHANT_CODE` | string (1-50 chars) | e.g. `DXXXX` (from Duitku merchant dashboard) |
| `DUITKU_API_KEY` | string | Merchant project API key (**NEVER** commit secret values) |
| `DUITKU_ENVIRONMENT` | `'sandbox'` \| `'production'` | Default `'sandbox'`. |
| `DUITKU_ALLOW_PRODUCTION` | boolean (`'true'` \| `'false'`) | Explicit opt-in safety guard required for production |
| `DUITKU_CALLBACK_URL` | string (HTTPS URL, max 255) | e.g. `https://yourdomain.com/api/webhooks/duitku` |
| `DUITKU_RETURN_URL` | string (HTTPS URL, max 255) | e.g. `https://yourdomain.com/checkout/return` |
| `DUITKU_EXPIRY_PERIOD_MINUTES` | integer (1-1440) | e.g. `1440` (VA) or `60` (QRIS) |

> **Security Rule**: Production endpoints (`https://passport.duitku.com`) are hard-disabled unless `environment === 'production'` AND `allowProduction === true`. Origins are hardcoded to prevent SSRF.

---

## 3. Allowed Payment Channels (QRIS & VA Only)

The adapter strictly rejects credit cards (`VC`), retail (`FT`, `IR`), paylaters (`DN`, `AT`), or e-wallets (`OV`, `SA`, `LF`, `LA`, `DA`) even if requested by a client or mistakenly configured.

The server config must explicitly map enabled channels:

```ts
const allowedChannels: Record<string, 'qris' | 'va'> = {
  // Virtual Accounts (VA)
  BC: 'va', // BCA Virtual Account
  M2: 'va', // Mandiri Virtual Account
  VA: 'va', // Maybank Virtual Account
  I1: 'va', // BNI Virtual Account
  B1: 'va', // CIMB Niaga Virtual Account
  BT: 'va', // Permata Virtual Account
  BR: 'va', // BRIVA (BRI)
  BV: 'va', // BSI Virtual Account
  // QRIS
  SP: 'qris', // ShopeePay QRIS
  NQ: 'qris', // Nobu QRIS
  SQ: 'qris', // Nusapay QRIS
};
```

---

## 4. Cryptographic Formulas & Signature Protocol

Duitku has deprecated MD5 signatures (32 hex characters are obsolete and rejected by the adapter). All operations use **HMAC-SHA256** (64 lowercase hex characters) signed with the merchant `apiKey`.

### A. Inquiry Signature (`createInvoice`)
- **Formula**: `HMAC_SHA256(apiKey, merchantCode + merchantOrderId + paymentAmount)`
- **Endpoint**:
  - Sandbox: `POST https://sandbox.duitku.com/webapi/api/merchant/v2/inquiry`
  - Production: `POST https://passport.duitku.com/webapi/api/merchant/v2/inquiry`
- **Crucial Rule**: `statusCode: "00"` means invoice **CREATED**, NOT paid.

### B. Callback Signature (`verifyCallback`)
- **Formula**: `HMAC_SHA256(apiKey, merchantCode + amount + merchantOrderId)`
- **Note**: Parameter order is **DIFFERENT** from inquiry (`amount` precedes `merchantOrderId`).
- **Encoding**: `application/x-www-form-urlencoded`.
- **Duplicate Form Keys**: Fail-closed parsing rejects parameter pollution (duplicate keys).

### C. Status Signature (`checkTransactionStatus`)
- **Formula**: `HMAC_SHA256(apiKey, merchantCode + merchantOrderId)`
- **Endpoint**:
  - Sandbox: `POST https://sandbox.duitku.com/webapi/api/merchant/transactionStatus`
  - Production: `POST https://passport.duitku.com/webapi/api/merchant/transactionStatus`

---

## 5. Critical Callback Security Architecture

### Why Valid Callback Signature Alone Is NOT Proof of Payment
In Duitku's callback specification:
1. The HMAC signature signs **ONLY**: `merchantCode + amount + merchantOrderId`.
2. The HMAC signature **DOES NOT SIGN**: `resultCode`, `reference`, or `paymentCode`.
3. Consequently, an attacker or compromised payload could modify `resultCode` from `01` (failed) to `00` (success) without invalidating the cryptographic signature.

### Mandated Fulfillment Protocol
- `verifyCallback()` returns `requiresStatusVerification: true` and **NEVER** issues an `authorizedPaid` grant.
- When a callback notification arrives:
  1. Verify cryptographic HMAC signature.
  2. Verify payload bindings against persisted database order (`merchantCode`, `merchantOrderId`, `amount`, `reference`, `paymentMethod`).
  3. **Mandatory Step**: Query `checkTransactionStatus()` directly from Duitku's server.
  4. Only if `checkTransactionStatus()` returns `statusCode: "00"` (mapped to `status: "SUCCESS"`) with verified stored bindings (`merchantOrderId`, `reference`, `amount`), execute atomic fulfillment in a database transaction.

### Status Code Semantics Difference
- **Callback**:
  - `resultCode: "00"` = Success Notification
  - `resultCode: "01"` = **FAILED** Notification
- **Transaction Status**:
  - `statusCode: "00"` = **SUCCESS** (Paid)
  - `statusCode: "01"` = **PENDING** (Waiting for buyer payment - NOT failed!)
  - `statusCode: "02"` = **CANCELED** / Expired
  - Other codes = **UNKNOWN** (Fail-closed)

---

## 6. Reliability & Failure Handling

1. **No Automatic Invoice Retries**:
   If an inquiry HTTP request times out, aborts, or throws a network error, the adapter returns `errorType: 'AMBIGUOUS_ERROR'` with `requiresReview: true`. The invoice may already have been created on Duitku's servers. The caller must inspect the existing order status before creating a new invoice.
2. **Status Read Errors**:
   If `checkTransactionStatus()` encounters a network or HTTP error, it returns `status: 'UNKNOWN'` and `requiresReview: true`. It must **never** be treated as `paymentFailed`.
3. **No Unbounded Polling**:
   Duitku API enforces strict rate limits on `transactionStatus`. The adapter dispatches a single request per call. Do not implement automated tight cron loops.
4. **Secret & PII Redaction**:
   Adapter errors and results never expose the `apiKey`, raw signatures, or customer PII (`customerName`, `spUserHash`). The `verifyCallback` DTO returns minimal, sanitized notification fields only.
5. **Gateway 5xx & Deadline Guards**:
   - HTTP 5xx responses from the gateway during invoice creation return `AMBIGUOUS_ERROR` with `requiresReview: true` because the provider gateway may have committed the invoice before failure.
   - Configured `timeoutMs` enforces a hard deadline covering both HTTP dispatch and response body reading (`res.json()`).
   - Payment URLs with userinfo credentials (`user:pass@host`) are strictly rejected.
   - `getPaymentMethods()` helper automatically filters out credit card (`VC`) and unapproved channels, returning only configured QRIS and VA channels.

---

## 7. Next Steps for Live Readiness

1. **Merchant Activation**: Complete Duitku business entity verification and obtain official production API key & merchant code.
2. **Public HTTPS Webhook**: Expose an authenticated Next.js Route Handler on a public HTTPS domain. Whitelist Duitku sandbox/production outgoing IP addresses.
3. **DB Outbox & Idempotent Fulfillment**: Implement transactional order persistence, locking, and idempotency keys before processing fulfillment grants.
4. **End-to-End Sandbox Testing**: Execute live test payments using Duitku sandbox virtual bank simulators and QRIS test apps.
