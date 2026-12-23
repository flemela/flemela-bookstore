# Paystack on Flemela: audit and execution plan

Executor: Inkling 2 Mini. Repos: **BE** = `kauntaos-api` (root), **FE** = `flemela`.

## Part A: Audit

Based on a static read of both repomix exports. Nothing was run.

### Already built (do not rebuild)
- BE: encrypted per-store keys, initialize, verify, amount/currency/reference checks, HMAC webhook with dedupe, transactional settlement, admin re-verify route.
- FE: admin setup page, admin order badges and re-verify, checkout option, redirect, return page, retry/switch method.

### Gaps to close

| ID | Severity | Problem | Task |
|----|----------|---------|------|
| P1 | Critical | With `SWEEPER_MODE=live`, unpaid-looking Paystack orders are cancelled after 30 min without asking Paystack. A paid order with a missed webhook is lost. In dry mode or without Redis, nothing reconciles. | T3 |
| P2 | High | `abandoned` on verify fails the order and restocks, although the checkout link can still be resumed. | T1 |
| P3 | High | Retrying a restocked order can take payment with no stock reserved. | T2 |
| P4 | High | When the delivery fee needs merchant confirmation, Paystack charges without it. | T4, T7 |
| P5 | Medium | Checkout sends no stable `Idempotency-Key`, so a lost response can create a second order. | T6 |
| P6 | Medium | Cart is cleared before payment happens. | T6, T8 |
| P7 | Medium | Return page polls the database but asks Paystack only once. | T8 |
| P8 | Medium | Admin cannot re-verify a `failed` order, and the toast reports success whatever the result. | T9 |
| P9 | Medium | `run-all-tests.ts` imports `./paystack.test`, which is absent from the export. | T5 |

## Part B: Rules for the executor

### Order of work
T0, T1, T2, T3, T4, T5, T6, T7, T8, T9, T10. One task at a time. Do not reorder.

### Anti-loop rules (strict)
1. Keep a file `PAYSTACK_PROGRESS.md` in BE with one line per task: `T1 DONE`, `T1 BLOCKED: <reason>`. Read it before starting any task. Never redo a DONE task.
2. Read a file once before editing it. Re-read only after an edit failed or succeeded on that file.
3. Never run the same command twice unless a file changed in between.
4. Each edit gets 2 attempts. Each failing check gets 2 fix attempts. Then write BLOCKED and stop.
5. Maximum 10 tool calls per task. At 10, write BLOCKED and stop.
6. If a FIND block is not found, search once for its first line. If still not found, check whether the new code already exists. If it does, mark DONE. If not, BLOCKED.
7. If a FIND block matches more than once, BLOCKED. Do not guess.
8. No repo-wide exploration, no refactors, no formatting changes, no new dependencies, no migrations.
9. Do not start dev servers, watchers or anything that does not exit.
10. When stopping, report: tasks done, task blocked, exact error. Then make no more tool calls.

### Edit format
FIND text is exact, including indentation. Replace it with REPLACE. Change nothing else.

## T0: Baseline
1. BE: `npm run type-check`. FE: `npm run typecheck`.
2. Record the error counts in `PAYSTACK_PROGRESS.md`. Later checks pass if the count does not rise.
3. If dependencies are missing, run `npm ci` once in that repo.

## T1: A failed or abandoned attempt must not kill the order (BE)

### T1.1
File: BE `src/modules/payments/paystack.service.ts`

FIND
```ts
  if (verification.status === 'failed' || verification.status === 'abandoned') {
    return settleFailedPaystackPayment(
      attempt,
      verification.status === 'abandoned' ? 'abandoned' : 'failed',
      verification.gatewayResponse || `Paystack transaction ${verification.status}`
    );
  }
```
REPLACE
```ts
  // 'abandoned' means not completed yet: the customer can still resume the same link.
  if (verification.status === 'failed') {
    return settleFailedPaystackPayment(
      attempt,
      'failed',
      verification.gatewayResponse || 'Paystack transaction failed'
    );
  }
```

### T1.2
File: BE `src/modules/orders/payment-settlement.service.ts`

FIND
```ts
    // A stale attempt must not fail an order that has a newer active reference.
    const isCurrentAttempt = order.payment_reference === attempt.reference || order.payment_reference === null;
    if (isCurrentAttempt) {
      await client.query(
        `UPDATE orders SET payment_status = 'failed', updated_at = NOW() WHERE id = $1`,
        [order.id]
      );
      await restoreVariantStockTransactional(client, order.id, `Paystack payment ${status}: ${reason}`);
    }

    await client.query('COMMIT');
    return {
      orderId: order.id,
      reference: attempt.reference,
      paymentStatus: isCurrentAttempt ? 'failed' : 'pending',
```
REPLACE
```ts
    // Only the attempt fails. The order stays pending so the customer can retry.
    // Stock is released by the Paystack reconcile job when the order expires.
    await client.query('COMMIT');
    return {
      orderId: order.id,
      reference: attempt.reference,
      paymentStatus: order.payment_status,
```

### T1.3
Same file.

FIND
```ts
  insertOrderStatusHistoryTransactional,
  restoreVariantStockTransactional,
} from './orders.queries';
```
REPLACE
```ts
  insertOrderStatusHistoryTransactional,
} from './orders.queries';
```
Check: `npm run type-check`.

## T2: Block payment on restocked or cancelled orders (BE)
File: BE `src/modules/public/public.service.ts`

### T2.1
FIND
```ts
    customer_phone: string;
  }>(
    `SELECT id, org_id, total::text AS total, status, payment_method, payment_status,
            payment_reference, customer_phone
     FROM   orders
```
REPLACE
```ts
    customer_phone: string;
    stock_restored: boolean;
  }>(
    `SELECT id, org_id, total::text AS total, status, payment_method, payment_status,
            payment_reference, customer_phone, COALESCE(stock_restored, FALSE) AS stock_restored
     FROM   orders
```
If FIND fails only on the `customer_phone: string;` context, use rule 6.

### T2.2
FIND
```ts
  const cleanPhone = parsed.data.phone ? normalizeCustomerPhone(parsed.data.phone) : order.customer_phone;
```
REPLACE
```ts
  if (order.stock_restored || order.status === 'cancelled') {
    throw new AppError('This order has expired. Please place a new order.', 409, true, {
      code: 'ORDER_EXPIRED',
    });
  }

  const cleanPhone = parsed.data.phone ? normalizeCustomerPhone(parsed.data.phone) : order.customer_phone;
```
Check: `npm run type-check`.

## T3: Reconcile with Paystack before expiring (BE)

### T3.1
Create BE `src/jobs/handlers/reconcile-pending-paystack.ts`
```ts
import pino from 'pino';
import { pool } from '../../config/db';
import { verifyAndSettlePaystackPayment } from '../../modules/payments/paystack.service';
import {
  getLatestPaystackAttempt,
  markLatestPaystackAttemptAbandoned,
} from '../../modules/payments/paystack.queries';
import {
  markOrderPaymentFailedTransactional,
  restoreVariantStockTransactional,
  insertOrderStatusHistoryTransactional,
} from '../../modules/orders/orders.queries';

const logger = pino();
const EXPIRE_AFTER_MS = 60 * 60 * 1000;

async function expireOrder(orderId: string): Promise<boolean> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const locked = await client.query(
      `SELECT id FROM orders
       WHERE id = $1 AND status = 'pending' AND payment_status = 'pending'
         AND payment_method = 'paystack'
       FOR UPDATE`,
      [orderId]
    );
    if (locked.rows.length === 0) {
      await client.query('ROLLBACK');
      return false;
    }
    await markOrderPaymentFailedTransactional(client, orderId);
    await client.query(`UPDATE orders SET status = 'cancelled', updated_at = NOW() WHERE id = $1`, [orderId]);
    await restoreVariantStockTransactional(client, orderId, 'Paystack payment window expired');
    await insertOrderStatusHistoryTransactional(client, orderId, 'cancelled', 'system:paystack-reconcile');
    await client.query('COMMIT');
    return true;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

export async function reconcilePendingPaystack(): Promise<{ checked: number; paid: number; expired: number }> {
  const { rows } = await pool.query<{ id: string; created_at: Date }>(
    `SELECT id, created_at FROM orders
     WHERE payment_method = 'paystack' AND status = 'pending' AND payment_status = 'pending'
       AND COALESCE(stock_restored, FALSE) = FALSE
       AND created_at < NOW() - INTERVAL '5 minutes'
     ORDER BY updated_at ASC
     LIMIT 50`
  );

  let paid = 0;
  let expired = 0;
  for (const order of rows) {
    try {
      const attempt = await getLatestPaystackAttempt(order.id);
      const startedAt = attempt?.created_at ?? order.created_at;
      const isOld = Date.now() - new Date(startedAt).getTime() > EXPIRE_AFTER_MS;

      // No checkout link was ever issued, so nobody can pay it.
      if (attempt && attempt.authorization_url) {
        // Throws if Paystack is unreachable: the order is then left untouched.
        const result = await verifyAndSettlePaystackPayment(attempt.reference);
        if (result.paymentStatus === 'paid') {
          paid++;
          continue;
        }
      }

      if (isOld && (await expireOrder(order.id))) {
        await markLatestPaystackAttemptAbandoned(order.id);
        expired++;
      }
    } catch (err: unknown) {
      logger.warn({ orderId: order.id, err: err instanceof Error ? err.message : err }, 'Paystack reconcile skipped');
    }
  }
  return { checked: rows.length, paid, expired };
}
```

### T3.2
File: BE `src/jobs/queue.ts`

FIND
```ts
import { reconcilePendingMpesa } from './handlers/reconcile-pending-mpesa';
```
REPLACE
```ts
import { reconcilePendingMpesa } from './handlers/reconcile-pending-mpesa';
import { reconcilePendingPaystack } from './handlers/reconcile-pending-paystack';
```
FIND
```ts
    // 1b. Settle STK pushes whose callback never arrived, every 2 minutes
```
REPLACE
```ts
    await queue.upsertJobScheduler(
      'repeatable-paystack-reconcile',
      { pattern: '*/15 * * * *' },
      { name: 'reconcile-pending-paystack', data: {} }
    );

    // 1b. Settle STK pushes whose callback never arrived, every 2 minutes
```
FIND
```ts
        if (!hasActiveWork && !isDemoCleanup) {
```
REPLACE
```ts
        // Paystack reconcile always runs: the idle flag can expire before an order does.
        if (!hasActiveWork && !isDemoCleanup && job.name !== 'reconcile-pending-paystack') {
```
FIND
```ts
        if (job.name === 'reconcile-pending-mpesa') {
```
REPLACE
```ts
        if (job.name === 'reconcile-pending-paystack') {
          return await reconcilePendingPaystack();
        }

        if (job.name === 'reconcile-pending-mpesa') {
```

### T3.3
File: BE `src/jobs/handlers/abandoned-pending-orders.ts`

FIND
```ts
       AND o.payment_method IN ('mpesa', 'mpesa_direct', 'paypal', 'paystack')
```
REPLACE
```ts
       AND o.payment_method IN ('mpesa', 'mpesa_direct', 'paypal')
```
Check: `npm run type-check`.

## T4: No Paystack while the delivery fee is unconfirmed (BE)
File: BE `src/modules/orders/order-factory.ts`

FIND
```ts
    finalOrderTotal = Math.round((calculatedProductsSubtotal + deliveryFee) * 100) / 100;
```
REPLACE
```ts
    finalOrderTotal = Math.round((calculatedProductsSubtotal + deliveryFee) * 100) / 100;

    if (isPaystackPayment && !isDemoStore && deliveryFeeStatus === 'needs_merchant_confirmation') {
      throw new AppError('Paystack is unavailable until the delivery fee is confirmed. Choose another payment method.', 400, true, {
        code: 'PAYSTACK_DELIVERY_FEE_UNCONFIRMED',
      });
    }
```
Check: `npm run type-check`.

## T5: Paystack unit tests (BE)
If `src/tests/paystack.test.ts` already exists, mark DONE and skip. Otherwise create it:
```ts
import assert from 'assert';
import crypto from 'crypto';
import {
  amountToMinorUnits,
  paystackEnvironmentFromSecret,
  paystackEventKey,
  verifyPaystackWebhookSignature,
} from '../services/paystack.service';

export async function runPaystackTests(): Promise<void> {
  assert.strictEqual(amountToMinorUnits('10.50'), 1050);
  assert.strictEqual(amountToMinorUnits(1), 100);
  assert.throws(() => amountToMinorUnits('0'));
  assert.throws(() => amountToMinorUnits('1.005'));

  assert.strictEqual(paystackEnvironmentFromSecret('sk_test_x'), 'test');
  assert.strictEqual(paystackEnvironmentFromSecret('sk_live_x'), 'live');
  assert.throws(() => paystackEnvironmentFromSecret('pk_test_x'));

  const body = Buffer.from('{"event":"charge.success"}');
  const signature = crypto.createHmac('sha512', 'secret').update(body).digest('hex');
  assert.strictEqual(verifyPaystackWebhookSignature(body, signature, 'secret'), true);
  assert.strictEqual(verifyPaystackWebhookSignature(body, signature, 'other'), false);
  assert.strictEqual(paystackEventKey(body), paystackEventKey(Buffer.from(body)));
}
```
Check once: `npx tsx -e "import('./src/tests/paystack.test').then(m => m.runPaystackTests())"`. Do not run `npm test`: it needs a live database.

## T6: Checkout submit (FE)
File: FE `pages/checkout/index.vue`

### T6.1
FIND
```ts
async function handlePlaceOrder(): Promise<void> {
```
REPLACE
```ts
let lastAttempt: { signature: string; key: string } | null = null;

async function handlePlaceOrder(): Promise<void> {
```

### T6.2
FIND
```ts
    const response = await $fetch<{
      success: boolean;
      orderId: string;
```
REPLACE
```ts
    const signature = JSON.stringify(payload);
    if (lastAttempt?.signature !== signature) {
      lastAttempt = { signature, key: crypto.randomUUID() };
    }

    const response = await $fetch<{
      success: boolean;
      orderId: string;
```

### T6.3
FIND
```ts
      method: 'POST',
      body: payload,
    });

    clearCart();

    if (response.paystackAuthorizationUrl) {
```
REPLACE
```ts
      method: 'POST',
      body: payload,
      headers: { 'Idempotency-Key': lastAttempt!.key },
    });

    // For Paystack the cart is cleared by the confirm page once paid.
    if (response.paystackAuthorizationUrl) {
      sessionStorage.setItem('flemela_pending_paystack_order', response.orderId);
    } else {
      clearCart();
    }

    if (response.paystackAuthorizationUrl) {
```

### T6.4
FIND
```ts
    formError.value = err.data?.message || err.statusMessage || 'Checkout failed. Please try again.';
```
REPLACE
```ts
    // Keep the key only when no response arrived.
    if (err.statusCode) lastAttempt = null;
    formError.value = err.data?.message || err.statusMessage || 'Checkout failed. Please try again.';
```

## T7: Hide Paystack when the fee is unconfirmed (FE)
File: FE `pages/checkout/index.vue`

### T7.1
FIND
```ts
const deliveryFeeStatus = ref<'known' | 'needs_merchant_confirmation'>('known');
```
REPLACE
```ts
const deliveryFeeStatus = ref<'known' | 'needs_merchant_confirmation'>('known');
const paystackAvailable = computed(
  () =>
    paystackEnabled.value &&
    !(hasPhysicalItems.value && deliveryType.value === 'delivery' && deliveryFeeStatus.value === 'needs_merchant_confirmation'),
);
watch([paystackAvailable, paymentMethod], () => {
  if (paymentMethod.value === 'paystack' && !paystackAvailable.value) paymentMethod.value = 'mpesa_manual';
});
```

### T7.2
FIND
```html
<label v-if="paystackEnabled"
```
REPLACE
```html
<label v-if="paystackAvailable"
```
Check: `npm run typecheck`.

## T8: Return page (FE)
File: FE `pages/checkout/confirm.vue`

### T8.1 Imports
FIND
```ts
import { useToast } from '~/composables/useToast';
```
REPLACE
```ts
import { useToast } from '~/composables/useToast';
import { useCart } from '~/composables/useCart';
```
FIND
```ts
const { push: pushToast } = useToast();
```
REPLACE
```ts
const { push: pushToast } = useToast();
const { clearCart } = useCart();
```

### T8.2 Clear cart when paid
FIND
```ts
    orderData.value = data;
```
REPLACE
```ts
    orderData.value = data;

    if (data.paymentStatus === 'paid' && sessionStorage.getItem('flemela_pending_paystack_order') === data.orderId) {
      clearCart();
      sessionStorage.removeItem('flemela_pending_paystack_order');
    }
```

### T8.3 Ask Paystack while polling
FIND
```ts
    pollInterval = setInterval(() => fetchStatus(), 3500);
```
REPLACE
```ts
    pollInterval = setInterval(() => {
      if (isPaystackOrder.value && pollAttempts.value % 5 === 0) {
        pollAttempts.value++;
        verifyPaystackReturn(true);
      } else {
        fetchStatus();
      }
    }, 3500);
```
FIND
```ts
async function verifyPaystackReturn(): Promise<void> {
  const reference = paystackReturnReference.value || orderData.value?.paystackReference;
```
REPLACE
```ts
async function verifyPaystackReturn(silent = false): Promise<void> {
  const reference = orderData.value?.paystackReference || paystackReturnReference.value;
```
FIND
```ts
    await fetchStatus();
    if (orderData.value?.paymentStatus === 'paid') {
      pushToast({ message: 'Paystack payment confirmed!', variant: 'success' });
    } else {
```
REPLACE
```ts
    await fetchStatus();
    if (orderData.value?.paymentStatus === 'paid') {
      pushToast({ message: 'Paystack payment confirmed!', variant: 'success' });
    } else if (!silent) {
```
FIND
```ts
  } catch (err: any) {
    pushToast({
      message: err.data?.message || err.statusMessage || 'Could not verify Paystack payment yet',
      variant: 'error',
    });
```
REPLACE
```ts
  } catch (err: any) {
    if (!silent) pushToast({
      message: err.data?.message || err.statusMessage || 'Could not verify Paystack payment yet',
      variant: 'error',
    });
```
FIND
```ts
  isCheckingStatus.value = true;
  try {
    await fetchStatus();
```
REPLACE
```ts
  isCheckingStatus.value = true;
  try {
    if (isPaystackOrder.value) await verifyPaystackReturn(true);
    await fetchStatus();
```

### T8.4 Failed attempt UI
FIND
```html
<span>Listening for Paystack confirmation...</span>
```
REPLACE
```html
<span>{{ orderData?.paystackAttemptStatus === 'failed' ? 'That attempt did not go through.' : 'Listening for Paystack confirmation...' }}</span>
```
FIND
```html
<button v-if="paystackCheckoutUrl" type="button"
```
REPLACE
```html
<button v-if="orderData?.paystackAttemptStatus === 'failed'" type="button"
									class="px-3 py-1.5 bg-[#E8750D] hover:bg-[#C25E00] text-white rounded-lg font-bold transition-colors cursor-pointer text-xs"
									@click="recoveryMethod = 'paystack'; showPaymentRecovery = true">
									Try Again
								</button>

								<button v-else-if="paystackCheckoutUrl" type="button"
```

### T8.5 Correct reference label
FIND
```ts
` (M-Pesa Ref: ${orderData.value.paymentReference})`
```
REPLACE
```ts
` (${orderData.value.paymentMethod === 'paystack' ? 'Paystack' : 'M-Pesa'} Ref: ${orderData.value.paymentReference})`
```
Check: `npm run typecheck`.

## T9: Admin re-verify (FE)
File: FE `pages/admin/orders/index.vue`

### T9.1
FIND
```ts
    await $fetch(`/api/admin/orders/${orderId}/paystack-verify`, {
      method: 'POST',
      body: {},
    });
    pushToast({ message: 'Paystack payment re-verified against the provider.', variant: 'success' });
```
REPLACE
```ts
    const result = await $fetch<{ paymentStatus: string; requiresReview: boolean }>(
      `/api/admin/orders/${orderId}/paystack-verify`,
      { method: 'POST', body: {} },
    );
    pushToast({
      message: result.requiresReview
        ? 'Paystack checked: this payment needs manual review.'
        : `Paystack checked: payment is ${result.paymentStatus}.`,
      variant: result.paymentStatus === 'paid' && !result.requiresReview ? 'success' : 'info',
    });
```

### T9.2
FIND
```html
v-if="order.payment_status === 'pending' && order.payment_method === 'paystack'"
```
REPLACE
```html
v-if="order.payment_status !== 'paid' && order.payment_method === 'paystack'"
```
Check: `npm run typecheck`.

## T10: Final check, then stop
1. Run each type check once.
2. Report results and the list in Part C to the owner. Stop.

## Part C: Owner steps (not for the model)
1. On the backend host set `API_PUBLIC_URL` to the public HTTPS API origin (it defaults to localhost, which breaks the webhook URL).
2. Set `REDIS_URL`. Without Redis the reconcile job does not run. It queries the database every 15 minutes, so an idle Neon database will wake more often.
3. In the store admin, open Paystack Setup, save a `sk_test_` key with return URL `https://<your-store>/checkout/confirm`, then Verify.
4. In the Paystack dashboard, paste the webhook URL shown on that page, and enable the channels you want (M-Pesa, cards).
5. Deploy BE first, then FE.

### Test-mode acceptance
- [ ] Successful payment: order confirmed, downloads shown, cart empty.
- [ ] Close checkout without paying: order pending, cart intact, Resume works.
- [ ] Failed payment: Try Again creates a new attempt.
- [ ] Pay and close the tab with the webhook removed: order is paid within 20 minutes.
- [ ] Never pay: order cancelled and stock restored after 60 to 75 minutes.
- [ ] Out-of-radius delivery: Paystack option hidden.

Switch to a `sk_live_` key only after all pass (the owner's email must be verified).
