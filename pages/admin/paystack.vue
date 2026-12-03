<!-- pages/admin/paystack.vue -->
<script setup lang="ts">
import {
  AlertTriangle,
  CheckCircle2,
  Copy,
  CreditCard,
  ExternalLink,
  KeyRound,
  Link2,
  Loader2,
  Lock,
  RefreshCw,
  ShieldCheck,
  Trash2,
} from 'lucide-vue-next';
import AdminLayout from '~/components/admin/AdminLayout.vue';
import { useToast } from '~/composables/useToast';
import type { PaystackCredentialsStatus } from '~/server/api/admin/paystack.get';

definePageMeta({
  middleware: 'admin-auth',
});

const { push: pushToast } = useToast();
const config = useRuntimeConfig();
const siteName = String(config.public.siteName || 'the store');
const siteUrl = String(config.public.siteUrl || '').replace(/\/$/, '');

const { data: credentials, refresh } = await useFetch<PaystackCredentialsStatus | null>(
  '/api/admin/paystack',
);

const form = reactive({
  secretKey: '',
  checkoutReturnUrl: `${siteUrl}/checkout/confirm`,
});
const isSaving = ref(false);
const isVerifying = ref(false);
const isDisconnecting = ref(false);
const copied = ref(false);

const status = computed(() => credentials.value?.status || 'pending');
const isVerified = computed(() => status.value === 'verified');
const isDisabled = computed(() => status.value === 'disabled');
const statusLabel = computed(() => {
  switch (status.value) {
    case 'verified':
      return 'Verified and enabled';
    case 'failed':
      return 'Verification failed';
    case 'disabled':
      return 'Disconnected';
    default:
      return 'Awaiting verification';
  }
});

onMounted(() => {
  if (credentials.value?.checkout_return_url) {
    form.checkoutReturnUrl = credentials.value.checkout_return_url;
  }
});

function errorMessage(error: unknown): string {
  if (typeof error === 'object' && error !== null && 'statusMessage' in error) {
    const statusMessage = (error as { statusMessage?: unknown }).statusMessage;
    if (typeof statusMessage === 'string') return statusMessage;
  }
  if (error instanceof Error) return error.message;
  return 'Something went wrong. Please try again.';
}

async function handleSave(): Promise<void> {
  if (!form.secretKey.trim()) {
    pushToast({ message: 'Enter your Paystack secret key', variant: 'error' });
    return;
  }
  if (!/^https:\/\//i.test(form.checkoutReturnUrl.trim())) {
    pushToast({ message: 'The checkout return URL must use HTTPS', variant: 'error' });
    return;
  }

  isSaving.value = true;
  try {
    await $fetch('/api/admin/paystack', {
      method: 'POST',
      body: {
        secretKey: form.secretKey.trim(),
        checkoutReturnUrl: form.checkoutReturnUrl.trim(),
      },
    });
    form.secretKey = '';
    await refresh();
    pushToast({
      message: 'Credentials saved. Verify them before accepting Paystack payments.',
      variant: 'success',
    });
  } catch (error: unknown) {
    pushToast({ message: errorMessage(error), variant: 'error' });
  } finally {
    isSaving.value = false;
  }
}

async function handleVerify(): Promise<void> {
  isVerifying.value = true;
  try {
    const result = await $fetch<{ verified: boolean; message: string }>(
      '/api/admin/paystack/verify',
      { method: 'POST', body: {} },
    );
    await refresh();
    pushToast({
      message: result.message,
      variant: result.verified ? 'success' : 'error',
    });
  } catch (error: unknown) {
    pushToast({ message: errorMessage(error), variant: 'error' });
    await refresh();
  } finally {
    isVerifying.value = false;
  }
}

async function handleDisconnect(): Promise<void> {
  if (!window.confirm('Disconnect Paystack? New Paystack checkouts will be disabled.')) return;

  isDisconnecting.value = true;
  try {
    await $fetch('/api/admin/paystack', { method: 'DELETE' });
    await refresh();
    pushToast({
      message: 'Paystack disconnected. Existing pending payments can still be verified.',
      variant: 'success',
    });
  } catch (error: unknown) {
    pushToast({ message: errorMessage(error), variant: 'error' });
  } finally {
    isDisconnecting.value = false;
  }
}

async function copyWebhookUrl(): Promise<void> {
  const webhookUrl = credentials.value?.webhook_url;
  if (!webhookUrl) return;

  await navigator.clipboard.writeText(webhookUrl);
  copied.value = true;
  window.setTimeout(() => {
    copied.value = false;
  }, 2000);
}
</script>

<template>
  <AdminLayout>
    <div class="mx-auto max-w-4xl space-y-6">
      <header class="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <p class="text-xs font-semibold uppercase tracking-[0.22em] text-emerald-700">
            Payment settings
          </p>
          <h1 class="mt-2 text-3xl font-bold tracking-tight text-slate-900">Paystack setup</h1>
          <p class="mt-2 max-w-2xl text-sm leading-6 text-slate-600">
            Connect your own Paystack account to {{ siteName }}. Card details are collected on
            Paystack's secure hosted checkout and never touch this store.
          </p>
        </div>
        <div
          class="inline-flex w-fit items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-semibold"
          :class="{
            'border-emerald-200 bg-emerald-50 text-emerald-700': isVerified,
            'border-amber-200 bg-amber-50 text-amber-700': status === 'pending',
            'border-red-200 bg-red-50 text-red-700': status === 'failed',
            'border-slate-200 bg-slate-100 text-slate-600': isDisabled,
          }"
        >
          <span
            class="h-2 w-2 rounded-full"
            :class="{
              'bg-emerald-500': isVerified,
              'bg-amber-500': status === 'pending',
              'bg-red-500': status === 'failed',
              'bg-slate-400': isDisabled,
            }"
          />
          {{ statusLabel }}
        </div>
      </header>

      <section class="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <div class="flex items-start gap-3">
          <div class="rounded-xl bg-emerald-50 p-2.5 text-emerald-700">
            <CreditCard :size="22" />
          </div>
          <div>
            <h2 class="font-semibold text-slate-900">Account credentials</h2>
            <p class="mt-1 text-sm text-slate-600">
              The environment is detected from your secret key. A test key starts as
              <span class="font-medium text-slate-800">sk_test_</span>; a live key starts as
              <span class="font-medium text-slate-800">sk_live_</span>.
            </p>
          </div>
        </div>

        <div class="mt-6 grid gap-5">
          <label class="block">
            <span class="mb-2 flex items-center gap-2 text-sm font-medium text-slate-700">
              <KeyRound :size="16" />
              Paystack secret key
            </span>
            <input
              v-model="form.secretKey"
              type="password"
              autocomplete="off"
              placeholder="sk_test_… or sk_live_…"
              class="w-full rounded-xl border border-slate-300 bg-white px-4 py-3 font-mono text-sm text-slate-900 outline-none transition focus:border-emerald-600 focus:ring-4 focus:ring-emerald-100"
            />
            <span class="mt-2 block text-xs text-slate-500">
              Stored encrypted. It is never returned to the browser after saving.
            </span>
          </label>

          <label class="block">
            <span class="mb-2 flex items-center gap-2 text-sm font-medium text-slate-700">
              <Link2 :size="16" />
              Checkout return URL
            </span>
            <input
              v-model="form.checkoutReturnUrl"
              type="url"
              placeholder="https://your-store.example/checkout/confirm"
              class="w-full rounded-xl border border-slate-300 bg-white px-4 py-3 text-sm text-slate-900 outline-none transition focus:border-emerald-600 focus:ring-4 focus:ring-emerald-100"
            />
            <span class="mt-2 block text-xs text-slate-500">
              Paystack returns customers here after checkout. HTTPS is required; query strings and
              fragments are not allowed.
            </span>
          </label>
        </div>

        <div class="mt-6 flex flex-wrap gap-3">
          <button
            type="button"
            :disabled="isSaving"
            class="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-5 py-3 text-sm font-semibold text-white transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-60"
            @click="handleSave"
          >
            <Loader2 v-if="isSaving" :size="17" class="animate-spin" />
            <ShieldCheck v-else :size="17" />
            Save credentials
          </button>

          <button
            v-if="credentials?.secret_key_configured && !isDisabled"
            type="button"
            :disabled="isVerifying || isVerified"
            class="inline-flex items-center gap-2 rounded-xl border border-emerald-600 px-5 py-3 text-sm font-semibold text-emerald-700 transition hover:bg-emerald-50 disabled:cursor-not-allowed disabled:opacity-60"
            @click="handleVerify"
          >
            <Loader2 v-if="isVerifying" :size="17" class="animate-spin" />
            <RefreshCw v-else :size="17" />
            {{ isVerified ? 'Credentials verified' : 'Verify credentials' }}
          </button>

          <button
            v-if="credentials?.secret_key_configured && !isDisabled"
            type="button"
            :disabled="isDisconnecting"
            class="inline-flex items-center gap-2 rounded-xl border border-red-200 px-5 py-3 text-sm font-semibold text-red-700 transition hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-60"
            @click="handleDisconnect"
          >
            <Trash2 :size="17" />
            Disconnect
          </button>
        </div>

        <div
          v-if="credentials?.last_error"
          class="mt-5 flex gap-3 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800"
        >
          <AlertTriangle :size="18" class="mt-0.5 shrink-0" />
          <span>{{ credentials.last_error }}</span>
        </div>

        <div
          v-if="credentials"
          class="mt-5 flex gap-3 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900"
        >
          <CheckCircle2 :size="18" class="mt-0.5 shrink-0" />
          <span>
            {{ credentials.environment === 'live' ? 'Live' : 'Test' }} mode.
            {{ credentials.last_verified_at ? `Last verified ${new Date(credentials.last_verified_at).toLocaleString()}.` : 'Not verified yet.' }}
          </span>
        </div>
      </section>

      <section class="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <div class="flex items-start gap-3">
          <div class="rounded-xl bg-blue-50 p-2.5 text-blue-700">
            <Lock :size="22" />
          </div>
          <div class="min-w-0 flex-1">
            <h2 class="font-semibold text-slate-900">Webhook URL</h2>
            <p class="mt-1 text-sm text-slate-600">
              Add this URL in Paystack under Settings → API Keys & Webhooks. It is shared by this
              deployment and resolves the merchant from each payment reference.
            </p>
            <div class="mt-4 flex flex-col gap-3 sm:flex-row">
              <code
                class="min-w-0 flex-1 overflow-x-auto rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-xs text-slate-700"
              >{{ credentials?.webhook_url || 'Save credentials to generate your webhook URL' }}</code>
              <button
                v-if="credentials?.webhook_url"
                type="button"
                class="inline-flex items-center justify-center gap-2 rounded-xl border border-slate-300 px-4 py-3 text-sm font-semibold text-slate-700 transition hover:bg-slate-50"
                @click="copyWebhookUrl"
              >
                <Copy :size="16" />
                {{ copied ? 'Copied' : 'Copy' }}
              </button>
            </div>
            <a
              href="https://dashboard.paystack.com/#/settings/developers"
              target="_blank"
              rel="noopener noreferrer"
              class="mt-4 inline-flex items-center gap-1.5 text-sm font-semibold text-emerald-700 hover:text-emerald-800"
            >
              Open Paystack dashboard
              <ExternalLink :size="15" />
            </a>
          </div>
        </div>
      </section>
    </div>
  </AdminLayout>
</template>
