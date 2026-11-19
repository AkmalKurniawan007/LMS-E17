import { handleMidtransWebhook } from '@/lib/payments/midtrans-webhook.server';

export const runtime = 'nodejs';
export async function POST(request: Request): Promise<Response> {
  return handleMidtransWebhook(request);
}
