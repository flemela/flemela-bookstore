import { sokoClient } from '../../utils/sokoClient';

export interface PaystackCredentialsStatus {
  id?: string;
  org_id?: string;
  environment: 'test' | 'live';
  checkout_return_url: string;
  secret_key_configured: boolean;
  enabled: boolean;
  status: 'pending' | 'verified' | 'failed' | 'disabled';
  last_verified_at: string | null;
  last_error: string | null;
  webhook_url: string;
}

export default defineEventHandler(async (event) => {
  return sokoClient<PaystackCredentialsStatus | null>('/paystack-credentials', { event });
});
