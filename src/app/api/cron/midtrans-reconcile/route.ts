import { timingSafeEqual } from 'node:crypto';
import { sweepMidtransReconciliation } from '@/lib/payments/midtrans-reconcile-sweep.server';
import { verifyMarketingAdmin } from '@/utils/marketing-admin-auth';

export const runtime = 'nodejs';
export const maxDuration = 30;

const respond = (body: object, status: number) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });

function trustedScheduler(request: Request): boolean {
  const secret = process.env.CRON_SECRET;
  const authorization = request.headers.get('authorization');
  if (!secret || /\s/.test(secret) || !authorization) return false;
  const expected = Buffer.from(`Bearer ${secret}`);
  const received = Buffer.from(authorization);
  return expected.length === received.length && timingSafeEqual(expected, received);
}

async function handle(request: Request): Promise<Response> {
  // Next may dispatch HEAD through GET; HEAD must never trigger reconciliation.
  if (request.method !== 'GET' && request.method !== 'POST') return respond({ error: 'method_not_allowed' }, 405);
  try {
    const url = new URL(request.url);
    if (url.search) return respond({ error: 'invalid_request' }, 400);
    if (!trustedScheduler(request)) {
      if (request.method !== 'POST') return respond({ error: 'unauthorized' }, 401);
      if (request.headers.get('origin') !== url.origin) return respond({ error: 'forbidden' }, 403);
      const auth = await verifyMarketingAdmin();
      if (auth.ok !== true) return respond({ error: 'unauthorized' }, auth.status === 401 ? 401 : 403);
    }
    const result = await sweepMidtransReconciliation({ signal: request.signal });
    return respond(result, result.ok ? 200 : 503);
  } catch {
    return respond({ error: 'reconciliation_unavailable' }, 503);
  }
}

export const GET = handle;
export const POST = handle;
