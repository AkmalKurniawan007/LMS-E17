'use server'

import {
  createModularOrderAction,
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
  input: CreateModularOrderInput
): Promise<CreateModularOrderResult> {
  return createModularOrderAction(input)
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
