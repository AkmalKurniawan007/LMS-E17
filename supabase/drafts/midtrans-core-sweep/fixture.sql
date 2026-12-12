-- Only the legacy columns used by the selector, with their existing types.
CREATE ROLE anon;
CREATE ROLE authenticated;
CREATE ROLE service_role;
CREATE ROLE unprivileged;
CREATE TABLE public.checkout_gateway_accounts (
  id uuid PRIMARY KEY, provider text, environment text, merchant_code text, is_active boolean
);
CREATE TABLE public.checkout_intents (
  id uuid PRIMARY KEY, expected_order_id uuid UNIQUE, status text, payment_method text, environment text,
  channel_code text, gateway_account_id uuid, merchant_code text, scope_hash text, currency text
);
CREATE TABLE public.checkout_orders (
  id uuid PRIMARY KEY, user_id uuid, payment_method text, status text, scope_hash text, intent_id uuid
);
CREATE TABLE public.payment_invoices (
  id uuid PRIMARY KEY, order_id uuid UNIQUE, user_id uuid, gateway_account_id uuid, scope_hash text,
  merchant_order_id text, merchant_code text, environment text, channel_code text, payment_method text,
  currency text, status text, created_at timestamptz, expires_at timestamptz, payment_recorded boolean,
  contract_version integer
);
