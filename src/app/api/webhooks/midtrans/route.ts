import { after } from 'next/server';
import { handleMidtransWebhook } from '@/lib/payments/midtrans-webhook.server';
import { drainAdminPaymentWhatsapp } from '@/lib/notifications/admin-payment-whatsapp.server';

export const runtime = 'nodejs';
export async function POST(request: Request): Promise<Response> {
  const response = await handleMidtransWebhook(request);
  // Admin WhatsApp drain runs only after a durable 200 ACK and never affects the webhook response.
  if (response.status === 200) {
    try {
      after(async () => {
        try { await drainAdminPaymentWhatsapp({ limit: 5 }); } catch { /* drain never affects webhook */ }
      });
    } catch { /* scheduling failure never affects webhook */ }
  }
  return response;
}
