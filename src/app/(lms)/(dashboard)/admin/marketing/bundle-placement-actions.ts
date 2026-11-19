'use server';
import { listBundlePlacementBatches, placeCheckoutBundle } from '@/lib/payments/bundle-placement.server';
export async function listBundlePlacementBatchesAction(orderId: string) {
  return await listBundlePlacementBatches(orderId);
}
export async function placeCheckoutBundleAction(input: { orderId: string; batchId: string }) {
  return await placeCheckoutBundle(input);
}
