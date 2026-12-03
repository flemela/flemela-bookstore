import { z } from 'zod';
import { sokoClient } from '../../../utils/sokoClient';

const RetryPaymentSchema = z.object({
  paymentMethod: z.enum(['mpesa', 'mpesa_manual', 'mpesa_cash', 'paystack']),
  phone: z.string().trim().max(20).optional(),
  customerEmail: z.string().trim().email().nullable().optional(),
  mpesaCode: z.string().trim().max(50).nullable().optional(),
});

export interface RetryPaymentResponse {
  success: boolean;
  checkoutRequestId?: string;
  paystackReference?: string;
  authorizationUrl?: string;
}

export default defineEventHandler(async (event) => {
  const config = useRuntimeConfig();
  const orderId = getRouterParam(event, 'id');
  const parsed = RetryPaymentSchema.safeParse(await readBody(event));

  if (!orderId || !z.string().uuid().safeParse(orderId).success) {
    throw createError({ statusCode: 400, statusMessage: 'A valid order ID is required' });
  }
  if (!parsed.success) {
    throw createError({
      statusCode: 400,
      statusMessage: parsed.error.issues[0]?.message || 'Invalid payment recovery payload',
    });
  }

  return sokoClient<RetryPaymentResponse>(
    `/public/stores/${config.public.storeSlug}/orders/${orderId}/retry-payment`,
    { method: 'POST', body: parsed.data },
  );
});
