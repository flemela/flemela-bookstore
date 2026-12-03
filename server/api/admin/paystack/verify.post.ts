import { sokoClient } from '../../../utils/sokoClient';

export default defineEventHandler(async (event) => {
  return sokoClient<{ verified: boolean; message: string }>('/paystack-credentials/verify', {
    method: 'POST',
    body: {},
    event,
  });
});
