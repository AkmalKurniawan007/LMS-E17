import { after } from 'next/server';
import { handleMidtransWebhook } from '@/lib/payments/midtrans-webhook.server';
import { drainAdminPaymentWhatsapp } from '@/lib/notifications/admin-payment-whatsapp.server';

export const runtime = 'nodejs';
export async function POST(request: Request): Promise<Response> {
  // Filled only when this notification recorded a payment for the first time (replays never fill it).
  let paidOrderId = null as string | null;
  const placementOrderIds = new Set<string>();
  const response = await handleMidtransWebhook(request, {
    onPaymentRecorded: orderId => { paidOrderId = orderId; },
    onPlacementCandidate: orderId => { if (placementOrderIds.size < 2) placementOrderIds.add(orderId); },
  });
  // Admin WhatsApp drain and payment e-mails run only after a durable 200 ACK and never affect the webhook response.
  if (response.status === 200) {
    const emailOrderId = paidOrderId;
    const placeOrderIds = [...placementOrderIds];
    try {
      after(async () => {
        // Placement is a separate best-effort step after the durable ACK; it never affects payment or the response.
        if (placeOrderIds.length > 0) {
          try {
            const { tryAutoPlaceOrderWithServiceClient } = await import('@/lib/payments/midtrans-mentoring-placement.server');
            for (const orderId of placeOrderIds) await tryAutoPlaceOrderWithServiceClient(orderId, AbortSignal.timeout(8000));
          } catch { /* placement never affects webhook */ }
        }
        try { await drainAdminPaymentWhatsapp({ limit: 5 }); } catch { /* drain never affects webhook */ }
        if (emailOrderId) {
          try {
            // Loaded lazily so the e-mail stack is only touched when a payment was newly recorded.
            const { sendPaymentPaidEmails } = await import('@/lib/notifications/payment-paid-email.server');
            await sendPaymentPaidEmails(emailOrderId);
          } catch { /* e-mail never affects webhook */ }
        }
      });
    } catch { /* scheduling failure never affects webhook */ }
  }
  return response;
}
