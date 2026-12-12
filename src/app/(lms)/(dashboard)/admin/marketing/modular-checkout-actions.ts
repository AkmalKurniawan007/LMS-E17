'use server'

import {
  confirmModularOrderAction,
  getModularOrderWithItems,
} from '@/lib/modular-checkout.server'
import type {
  CreateModularOrderInput,
  CreateModularOrderResult,
  ConfirmModularOrderInput,
  ConfirmModularOrderResult,
  ModularOrderDTO,
} from '@/lib/modular-checkout'

export async function createModularOrder(
  _input: CreateModularOrderInput
): Promise<CreateModularOrderResult> {
  return { success: false, outcome: 'not_started', code: 'BAD_REQUEST', error: 'Metode pembayaran ini tidak tersedia. Gunakan QRIS.' }
}

export async function confirmModularOrder(
  input: ConfirmModularOrderInput
): Promise<ConfirmModularOrderResult> {
  return confirmModularOrderAction(input)
}

export async function getModularOrder(
  orderId: string
): Promise<{ success: true; order: ModularOrderDTO } | { success: false; error: string }> {
  return getModularOrderWithItems(orderId)
}
