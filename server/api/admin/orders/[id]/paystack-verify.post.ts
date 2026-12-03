import { sokoClient } from '../../../../utils/sokoClient';

export default defineEventHandler(async (event) => {
  const orderId = getRouterParam(event, 'id');
  if (!orderId) {
    throw createError({ statusCode: 400, statusMessage: 'Order ID is required' });
  }

  return sokoClient(`/orders/${orderId}/paystack/verify`, {
    method: 'POST',
    body: {},
    event,
  });
});
