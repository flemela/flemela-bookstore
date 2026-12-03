import { z } from 'zod';
import { sokoClient } from '../../../utils/sokoClient';

const VerifyPaystackSchema = z.object({
  reference: z.string().trim().min(1, 'Paystack reference is required').max(200),
});

export interface PaystackVerificationResponse {
  orderId: string;
  reference: string;
  paymentStatus: 'pending' | 'paid' | 'failed';
  orderStatus: string;
  alreadyPaid: boolean;
  requiresReview: boolean;
}

export default defineEventHandler(async (event) => {
  const config = useRuntimeConfig();
  const orderId = getRouterParam(event, 'id');
  const parsed = VerifyPaystackSchema.safeParse(await readBody(event));

  if (!orderId || !z.string().uuid().safeParse(orderId).success) {
    throw createError({ statusCode: 400, statusMessage: 'A valid order ID is required' });
  }
  if (!parsed.success) {
    throw createError({
      statusCode: 400,
      statusMessage: parsed.error.issues[0]?.message || 'Invalid Paystack verification payload',
    });
  }

  return sokoClient<PaystackVerificationResponse>(
    `/public/stores/${config.public.storeSlug}/orders/${orderId}/verify-paystack`,
    { method: 'POST', body: parsed.data },
  );
});
