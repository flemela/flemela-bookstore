import { sokoClient } from '../../utils/sokoClient';

export default defineEventHandler(async (event) => {
  return sokoClient<{ disabled: boolean }>('/paystack-credentials', {
    method: 'DELETE',
    event,
  });
});
