import { z } from 'zod';
import { sokoClient } from '../../utils/sokoClient';

const SavePaystackSchema = z.object({
  secretKey: z.string().trim().min(20, 'Paystack secret key is required').max(300),
  checkoutReturnUrl: z.string().trim().url('A valid checkout return URL is required').max(1000),
});

export default defineEventHandler(async (event) => {
  const parsed = SavePaystackSchema.safeParse(await readBody(event));
  if (!parsed.success) {
    throw createError({
      statusCode: 400,
      statusMessage: parsed.error.issues[0]?.message || 'Invalid Paystack credentials',
    });
  }

  return sokoClient('/paystack-credentials', {
    method: 'POST',
    body: parsed.data,
    event,
  });
});
