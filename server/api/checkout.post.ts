// =============================================================================
// server/api/checkout.post.ts
// Proxies idempotent order placement for M-Pesa and Paystack hosted checkout.
// =============================================================================

import { z } from 'zod';
import { sokoClient } from '../utils/sokoClient';
import { normalizeKenyanPhone, isValidKenyanPhone } from '../../utils/phone';

const CheckoutBodySchema = z.object({
  customerName: z.string().min(1, 'Full name is required').max(200),
  customerPhone: z
    .string()
    .min(9, 'Phone number is required')
    .refine((val) => isValidKenyanPhone(val), {
      message: 'Enter a valid Kenyan mobile number (e.g. 07XXXXXXXX or 01XXXXXXXX)',
    }),
  customerEmail: z
    .string()
    .email('Invalid email address')
    .nullable()
    .optional()
    .or(z.literal(''))
    .transform((v) => (v === '' ? null : v)),
  deliveryType: z.enum(['delivery', 'pickup']).default('delivery'),
  deliveryLocation: z.string().min(1, 'Delivery location or address is required'),
  paymentMethod: z.enum(['mpesa_manual', 'mpesa', 'mpesa_cash', 'paystack']).default('mpesa_manual'),
  mpesaCode: z
    .string()
    .max(50)
    .nullable()
    .optional()
    .transform((v) => (v ? v.trim().toUpperCase() : null)),
  notes: z.string().max(1000).nullable().optional(),
  customerLat: z.number().nullable().optional(),
  customerLng: z.number().nullable().optional(),
  items: z
    .array(
      z.object({
        product_id: z.string().uuid('Invalid product ID'),
        format_id: z.string().uuid('Invalid format ID').nullable().optional(),
        quantity: z.number().int().positive('Quantity must be greater than zero'),
        delivery_method: z.enum(['digital', 'pickup', 'delivery']).default('digital'),
      })
    )
    .min(1, 'Cannot checkout with an empty cart'),
}).superRefine((body, context) => {
  if (body.paymentMethod === 'paystack' && !body.customerEmail) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['customerEmail'],
      message: 'An email address is required for Paystack payments',
    });
  }
});

export default defineEventHandler(async (event) => {
  const config = useRuntimeConfig();
  const storeSlug = config.public.storeSlug;

  const rawBody = await readBody(event);
  const parsed = CheckoutBodySchema.safeParse(rawBody);

  if (!parsed.success) {
    throw createError({
      statusCode: 400,
      statusMessage: parsed.error.issues[0]?.message || 'Invalid checkout payload',
    });
  }

  const cleanPhone = normalizeKenyanPhone(parsed.data.customerPhone);
  const incomingKey = getHeader(event, 'idempotency-key');
  const idempotencyKey = incomingKey?.trim().slice(0, 200) || crypto.randomUUID();

  const payload = {
    customerName: parsed.data.customerName.trim(),
    customerPhone: cleanPhone,
    customerEmail: parsed.data.customerEmail,
    deliveryLocation: parsed.data.deliveryLocation.trim(),
    deliveryType: parsed.data.deliveryType,
    paymentMethod: parsed.data.paymentMethod,
    mpesaCode: parsed.data.mpesaCode,
    notes: parsed.data.notes?.trim() || null,
    customerLat: parsed.data.customerLat ?? null,
    customerLng: parsed.data.customerLng ?? null,
    items: parsed.data.items.map((item) => ({
      product_id: item.product_id,
      format_id: item.format_id || null,
      quantity: item.quantity,
      delivery_method: item.delivery_method,
    })),
  };

  try {
    const response = await sokoClient<{
      orderId: string;
      checkoutRequestId?: string;
      paystackReference?: string;
      paystackAuthorizationUrl?: string;
    }>(
      `/public/stores/${storeSlug}/orders`,
      {
        method: 'POST',
        body: payload,
        headers: { 'Idempotency-Key': idempotencyKey },
      }
    );

    return {
      success: true,
      orderId: response.orderId,
      checkoutRequestId: response.checkoutRequestId || null,
      paystackReference: response.paystackReference || null,
      paystackAuthorizationUrl: response.paystackAuthorizationUrl || null,
      phone: cleanPhone,
    };
  } catch (err: any) {
    throw createError({
      statusCode: err.statusCode || 500,
      statusMessage: err.statusMessage || 'Failed to place order',
      data: err.data,
    });
  }
});