<!-- pages/book/[slug].vue -->
<script setup lang="ts">
import { ref, computed, watch } from 'vue';
import {
  ShoppingBag,
  Truck,
  Download,
  BookOpen,
  CheckCircle2,
  Check,
} from 'lucide-vue-next';
import PromoTickerStrip from '~/components/storefront/PromoTickerStrip.vue';
import StoreNavbar from '~/components/storefront/StoreNavbar.vue';
import Breadcrumbs from '~/components/storefront/Breadcrumbs.vue';
import ShelfBookCard from '~/components/storefront/ShelfBookCard.vue';
import CartDrawer from '~/components/storefront/CartDrawer.vue';
import QuantityStepper from '~/components/storefront/QuantityStepper.vue';
import ToastContainer from '~/components/ui/ToastContainer.vue';
import { useCart } from '~/composables/useCart';
import { useToast } from '~/composables/useToast';
import type { Book, ProductFormat, BookFormatType } from '~/types';

const route = useRoute();
const router = useRouter();
const slug = computed(() => route.params.slug as string);

const config = useRuntimeConfig();
const baseUrl = config.public.siteUrl || 'https://www.flemelabookstore.com';

const { data: book, error } = await useFetch<Book>(`/api/products/${slug.value}`);
const { data: storeMetadata } = await useFetch<any>('/api/stores/current');
const tickerItems = computed(() => storeMetadata.value?.promo_ticker || []);

// ============================================================================
// SEO Head — dynamic meta tags, Open Graph, Twitter cards, canonical URL
// ============================================================================
const bookForSeo = computed(() => book.value);
const bookUrl = computed(() => `${baseUrl}/book/${slug.value}`);
const bookImage = computed(() => {
  if (!bookForSeo.value) return `${baseUrl}/images/book-placeholder.svg`;
  const rawImg = bookForSeo.value.images?.[0];
  if (!rawImg) return (bookForSeo.value as any).cover_image_url || `${baseUrl}/images/book-placeholder.svg`;
  if (typeof rawImg === 'string') return rawImg;
  return rawImg.image_url || (bookForSeo.value as any).cover_image_url || `${baseUrl}/images/book-placeholder.svg`;
});
const bookDescription = computed(() => {
  const b = bookForSeo.value;
  if (!b) return 'Discover authentic books and eBooks at Flemela Bookstore, Nairobi, Kenya.';
  const desc = b.description || '';
  const short = desc.length > 160 ? desc.slice(0, 160).trim() + '...' : desc;
  return short || `${b.name} by ${b.author || 'Original Edition'} — available at Flemela Bookstore, Nairobi.`;
});

useHead({
  title: computed(() => (bookForSeo.value ? `${bookForSeo.value.name} by ${bookForSeo.value.author || 'Original Edition'} — Flemela Bookstore` : 'Book Not Found — Flemela Bookstore')),
  link: [{ rel: 'canonical', href: bookUrl }],
  meta: [
    { name: 'description', content: bookDescription },
    { name: 'robots', content: 'index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1' },
    { name: 'googlebot', content: 'index, follow' },
    { property: 'og:type', content: 'product' },
    { property: 'og:url', content: bookUrl },
    { property: 'og:title', content: computed(() => bookForSeo.value ? `${bookForSeo.value.name} — Flemela Bookstore` : 'Book Not Found') },
    { property: 'og:description', content: bookDescription },
    { property: 'og:image', content: bookImage },
    { property: 'og:image:alt', content: computed(() => bookForSeo.value ? `Cover for ${bookForSeo.value.name}` : 'Book cover') },
    { property: 'og:site_name', content: 'Flemela Bookstore' },
    { property: 'og:price:amount', content: computed(() => bookForSeo.value ? bookForSeo.value.price.toString() : '0') },
    { property: 'og:price:currency', content: 'KES' },
    { name: 'twitter:card', content: 'summary_large_image' },
    { name: 'twitter:title', content: computed(() => bookForSeo.value ? `${bookForSeo.value.name} — Flemela Bookstore` : 'Book Not Found') },
    { name: 'twitter:description', content: bookDescription },
    { name: 'twitter:image', content: bookImage },
  ],
  script: [
    {
      type: 'application/ld+json',
      innerHTML: computed(() => {
        if (!bookForSeo.value) return '';
        const b = bookForSeo.value;
        const primaryImage = bookImage.value;
        const formats = b.formats || [];
        const hasDigital = formats.some((f) => f.format === 'pdf' || f.format === 'epub' || f.format === 'zip');
        const hardcopy = formats.find((f) => f.format === 'hardcopy');
        const offers = formats.map((f) => ({
          '@type': 'Offer',
          price: f.price,
          priceCurrency: 'KES',
          availability: (f.stock && f.stock > 0) ? 'https://schema.org/InStock' : 'https://schema.org/OutOfStock',
          itemCondition: 'https://schema.org/NewCondition',
          ...(f.compare_at_price && f.compare_at_price > f.price ? { priceValidUntil: b.sale_ends_at || null } : {}),
        }));
        if (hardcopy) {
          offers.push({
            '@type': 'Offer',
            price: hardcopy.price,
            priceCurrency: 'KES',
            availability: (hardcopy.stock && hardcopy.stock > 0) ? 'https://schema.org/InStock' : 'https://schema.org/OutOfStock',
            itemCondition: 'https://schema.org/NewCondition',
          });
        }
        return JSON.stringify({
          '@context': 'https://schema.org',
          '@graph': [
            {
              '@type': 'Book',
              '@id': `${bookUrl}#book`,
              name: b.name,
              author: b.author ? [{ '@type': 'Person', name: b.author }] : undefined,
              isbn: b.sku || undefined,
              bookFormat: hasDigital ? 'https://schema.org/Ebook' : 'https://schema.org/Hardcover',
              numberOfPages: undefined,
              publisher: {
                '@type': 'Organization',
                name: 'Flemela Bookstore',
                url: baseUrl,
              },
              image: primaryImage,
              url: bookUrl,
              description: b.description || undefined,
              ...(b.price > 0 ? { offers } : {}),
            },
            {
              '@type': 'BreadcrumbList',
              itemListElement: [
                {
                  '@type': 'ListItem',
                  position: 1,
                  name: 'Home',
                  item: baseUrl,
                },
                {
                  '@type': 'ListItem',
                  position: 2,
                  name: b.category_name || 'Catalog',
                  item: `${baseUrl}/#catalog-results`,
                },
                {
                  '@type': 'ListItem',
                  position: 3,
                  name: b.name,
                  item: bookUrl,
                },
              ],
            },
          ],
        });
      }),
    },
  ],
});

// "You May Also Like" rail — same category, current title excluded
const { data: suggestionsRes } = await useFetch<{ products?: Book[]; total?: number }>('/api/products', {
  query: {
    category: book.value?.category_name || undefined,
    limit: 12,
    sort: 'first_added',
  },
});

const suggestions = computed<Book[]>(() => {
  const list = suggestionsRes.value?.products ?? [];
  return list.filter((b) => b && b.id !== book.value?.id).slice(0, 10);
});


const suggestionRail = ref<HTMLElement | null>(null);

function onRailWheel(event: WheelEvent): void {
  const el = suggestionRail.value;
  if (!el) return;
  if (Math.abs(event.deltaY) <= Math.abs(event.deltaX)) return;
  const maxScroll = el.scrollWidth - el.clientWidth;
  const next = el.scrollLeft + event.deltaY;
  const canConsume =
    (event.deltaY > 0 && el.scrollLeft < maxScroll - 1) ||
    (event.deltaY < 0 && el.scrollLeft > 1);
  if (!canConsume) return;
  event.preventDefault();
  el.scrollTo({ left: next, behavior: 'auto' });
}

function onRailKeydown(event: KeyboardEvent): void {
  const el = suggestionRail.value;
  if (!el) return;
  const firstChild = el.firstElementChild as HTMLElement | null;
  const step = firstChild ? firstChild.clientWidth + 12 : 220;
  if (event.key === 'ArrowRight') {
    event.preventDefault();
    el.scrollBy({ left: step, behavior: 'smooth' });
  } else if (event.key === 'ArrowLeft') {
    event.preventDefault();
    el.scrollBy({ left: -step, behavior: 'smooth' });
  }
}

const { addItem } = useCart();
const { push: pushToast } = useToast();

const selectedFormatId = ref<string>('');
const quantity = ref<number>(1);
const isRecentlyAdded = ref(false);
let addedTimer: ReturnType<typeof setTimeout> | undefined;

// Dynamic Breadcrumb Trail
const breadcrumbItems = computed(() => [
  { label: 'Home', to: '/' },
  { label: book.value?.category_name || 'Catalog', to: '/#catalog-results' },
  { label: book.value?.name || 'Book Details' },
]);

// Filter available digital formats
const availableDigitalFormats = computed<ProductFormat[]>(() => {
  if (!book.value?.formats || book.value.formats.length === 0) return [];

  const rawDigitals = book.value.formats.filter((f) => {
    const isDigital = f.format === 'pdf' || f.format === 'epub' || f.format === 'zip';
    if (!isDigital) return false;
    if (book.value?.isSeed) return true;
    return Boolean(
      (f.file_url && f.file_url.trim().length > 0) ||
      (f.file_public_id && f.file_public_id.trim().length > 0)
    );
  });

  if (rawDigitals.length === 0) return [];

  const pBook = book.value.price ?? 0;
  const cpBook = book.value.compare_at_price ?? null;
  const hasParentSale = Boolean(cpBook && cpBook > pBook && pBook > 0);
  const parentDiscountRatio = hasParentSale && cpBook ? (cpBook - pBook) / cpBook : 0;

  return rawDigitals.map((f) => {
    let cp = f.compare_at_price && f.compare_at_price > f.price ? f.compare_at_price : null;
    if (!cp && hasParentSale && parentDiscountRatio > 0 && parentDiscountRatio < 1 && f.format === 'pdf') {
      cp = Math.round(f.price / (1 - parentDiscountRatio));
    }
    return {
      ...f,
      compare_at_price: cp,
    };
  });
});

const hasDigitalCopy = computed(() => availableDigitalFormats.value.length > 0);

// Guaranteed Hardcopy Format
const hardcopyFormat = computed<ProductFormat | null>(() => {
  const existing = book.value?.formats?.find((f) => f.format === 'hardcopy');
  if (existing) {
    return {
      ...existing,
      compare_at_price: existing.compare_at_price || book.value?.compare_at_price || null,
    };
  }

  if (hasDigitalCopy.value || book.value?.price) {
    return {
      id: `synthetic-hardcopy-${book.value?.id || 'book'}`,
      product_id: book.value?.id || 'book',
      format: 'hardcopy' as BookFormatType,
      price: book.value?.price || 999,
      compare_at_price: book.value?.compare_at_price || null,
      file_url: null,
      file_public_id: null,
      file_size_bytes: null,
      stock: book.value?.stock ?? 10,
      created_at: book.value?.created_at || '',
      updated_at: book.value?.updated_at || '',
    };
  }

  return null;
});

// Combined Available Formats
const displayFormats = computed<ProductFormat[]>(() => {
  const list: ProductFormat[] = [...availableDigitalFormats.value];
  if (hardcopyFormat.value) {
    list.push(hardcopyFormat.value);
  }
  return list;
});

// Default to digital format if present, else hardcopy
watch(
  displayFormats,
  (fmts) => {
    if (fmts && fmts.length > 0) {
      if (!fmts.some((f) => f.id === selectedFormatId.value)) {
        const digital = fmts.find((f) => f.format === 'pdf' || f.format === 'epub' || f.format === 'zip');
        selectedFormatId.value = (digital || fmts[0]).id;
      }
    }
  },
  { immediate: true }
);

const activeFormat = computed<ProductFormat | undefined>(() => {
  return displayFormats.value.find((f) => f.id === selectedFormatId.value) || displayFormats.value[0];
});

const isPhysicalHardcopy = computed(() => activeFormat.value?.format === 'hardcopy');

// Pricing Calculations
const activePricing = computed(() => {
  if (!activeFormat.value) {
    return {
      currentPrice: book.value?.price ?? 0,
      originalPrice: null,
      discountPercentage: 0,
    };
  }

  const p = activeFormat.value.price;
  const cp = activeFormat.value.compare_at_price ?? null;

  if (cp !== null && cp !== undefined && cp > 0 && p > 0 && cp !== p) {
    const minP = Math.min(p, cp);
    const maxP = Math.max(p, cp);
    const diff = maxP - minP;
    const percentDown = Math.round((diff / maxP) * 100);

    return {
      currentPrice: minP,
      originalPrice: maxP,
      discountPercentage: percentDown > 0 ? percentDown : 0,
    };
  }

  return {
    currentPrice: p,
    originalPrice: null,
    discountPercentage: 0,
  };
});

const primaryImage = computed(() => {
  if (!book.value) return 'https://www.flemelabookstore.com/images/book-placeholder.svg';
  const rawImg = book.value.images?.[0];
  if (!rawImg) return (book.value as any).cover_image_url || 'https://www.flemelabookstore.com/images/book-placeholder.svg';
  if (typeof rawImg === 'string') return rawImg;
  return rawImg.image_url || (book.value as any).cover_image_url || 'https://www.flemelabookstore.com/images/book-placeholder.svg';
});

function formatCurrency(val: number): string {
  return `KSh ${val.toLocaleString('en-KE')}`;
}

function formatFileSize(bytes: number | null | undefined): string {
  if (!bytes) return 'Digital Edition';
  const mb = bytes / (1024 * 1024);
  return `${mb.toFixed(1)} MB`;
}

const formatNoticeText = computed(() => {
  return isPhysicalHardcopy.value
    ? 'Physical copies dispatched for Doorstep Delivery or Free Store Pickup at Diamond Mall.'
    : 'Instant download links issued for eBooks immediately upon payment.';
});

const addToCartButtonLabel = computed(() => {
  if (isRecentlyAdded.value) return 'Added to Cart ✓';
  const actionText = isPhysicalHardcopy.value ? 'Add Hardcopy to Cart' : 'Add eBook to Cart';
  const priceMultiplier = isPhysicalHardcopy.value ? quantity.value : 1;
  const priceText = activeFormat.value ? ` • ${formatCurrency(activePricing.value.currentPrice * priceMultiplier)}` : '';
  return `${actionText}${priceText}`;
});

function handleSearch(queryText: string): void {
  router.push({ path: '/', query: { q: queryText } });
}

function handleCategorySelect(category: string): void {
  router.push({ path: '/', query: { category } });
}

function handleAddToCart(): void {
  if (!book.value || !activeFormat.value) return;
  const isPhysical = activeFormat.value.format === 'hardcopy';
  const qty = isPhysical ? quantity.value : 1;

  const isSynthetic = !activeFormat.value.id || activeFormat.value.id.startsWith('synthetic-');
  const validFormatId = isSynthetic ? '' : activeFormat.value.id;

  addItem({
    productId: book.value.id,
    formatId: validFormatId,
    title: book.value.name,
    format: activeFormat.value.format,
    price: activePricing.value.currentPrice,
    compare_at_price: activePricing.value.originalPrice,
    quantity: qty,
    deliveryMethod: isPhysical ? 'delivery' : 'digital',
    coverUrl: primaryImage.value,
    author: book.value.author,
  });

  isRecentlyAdded.value = true;
  if (addedTimer) clearTimeout(addedTimer);
  addedTimer = setTimeout(() => {
    isRecentlyAdded.value = false;
  }, 1400);

  pushToast({
    message: `Added "${book.value.name}" (${activeFormat.value.format.toUpperCase()}) to cart!`,
    variant: 'success',
  });
}
</script>

<template>
	<div class="min-h-screen flex flex-col bg-paper-canvas text-[#141E1A] antialiased">
		<!-- Active Dynamic Store Ticker -->
		<PromoTickerStrip :messages="tickerItems" />

		<!-- Unified Storefront Navbar -->
		<StoreNavbar @search="handleSearch" @select-category="handleCategorySelect" />

		<main class="max-w-5xl mx-auto w-full py-4 sm:py-6 px-4 sm:px-6 space-y-4 flex-1">
			<!-- Apple-Grade Hierarchical Breadcrumbs -->
			<Breadcrumbs :items="breadcrumbItems" />

			<div v-if="error || !book"
				class="bg-white rounded-2xl border border-slate-200 p-12 text-center space-y-3 shadow-subtle">
				<BookOpen :size="36" class="mx-auto text-slate-400 opacity-40" />
				<h2 class="font-display font-bold text-lg text-[#141E1A]">Book Not Found</h2>
				<p class="text-xs text-[#5F6964]">The requested title may have been unlisted or moved.</p>
				<NuxtLink to="/" class="inline-block text-xs font-bold text-[#E8750D] underline pt-2">
					Return to homepage
				</NuxtLink>
			</div>

			<!-- Main Editorial Book Card -->
			<div v-else
				class="bg-white rounded-2xl border border-slate-200/80 p-6 sm:p-10 grid md:grid-cols-12 gap-8 lg:gap-12 shadow-card">
				<!-- Cover Art Frame (5 cols) -->
				<div class="md:col-span-5 flex justify-center items-start">
					<div
						class="w-full max-w-[280px] sm:max-w-[320px] aspect-[3/4] bg-slate-50 rounded-xl overflow-hidden shadow-medium border border-slate-200 relative">
						<img :src="primaryImage" :alt="`Cover for ${book.name}`" class="w-full h-full object-cover"
							width="320" height="426"
							@error="($event.target as HTMLImageElement).src = '/images/book-placeholder.svg'" />
						<div v-if="activePricing.discountPercentage > 0 || book.badge"
							class="absolute top-3 left-3 z-10 flex flex-col gap-1.5">
							<span v-if="activePricing.discountPercentage > 0"
								class="text-[9.5px] font-mono font-bold uppercase tracking-wider px-2 py-0.5 rounded bg-red-600 text-white shadow-xs">
								-{{ activePricing.discountPercentage }}% OFF
							</span>
							<span v-if="book.badge"
								class="text-[9.5px] font-mono font-bold uppercase tracking-wider px-2.5 py-0.5 rounded bg-[#141E1A] text-white shadow-xs">
								★ {{ book.badge }}
							</span>
						</div>
					</div>
				</div>

				<!-- Details & Selector (7 cols) -->
				<div class="md:col-span-7 space-y-5 text-left">
					<div class="space-y-1">
						<span class="text-[10px] uppercase font-mono font-bold tracking-widest text-[#E8750D] block">
							{{ book.category_name || 'General' }}
						</span>
						<h1 class="font-display text-2xl sm:text-3xl font-bold text-[#141E1A] leading-tight">
							{{ book.name }}
						</h1>
						<p class="text-xs text-[#5F6964]">
							By <strong class="text-[#141E1A] font-semibold">{{ book.author || 'Original Edition'
								}}</strong>
						</p>
					</div>

					<!-- Format Choice -->
					<div class="space-y-2.5 pt-3 border-t border-slate-200/80">
						<label class="text-xs font-bold uppercase text-[#141E1A] tracking-wider block font-sans">
							Choose Reading Format:
						</label>

						<div class="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
							<label v-for="fmt in displayFormats" :key="fmt.id"
								class="border rounded-xl p-3 flex flex-col justify-between cursor-pointer transition-all text-left select-none"
								:class="selectedFormatId === fmt.id
                  ? 'border-[#E8750D] bg-[#FFF7ED] ring-1 ring-[#E8750D]/30 shadow-xs'
                  : 'border-slate-200 hover:border-slate-300 bg-white'">
								<input type="radio" :value="fmt.id" v-model="selectedFormatId" class="sr-only" />

								<div class="space-y-1">
									<div
										class="flex justify-between items-center text-xs font-bold text-[#141E1A] uppercase">
										<span>{{ fmt.label && fmt.label.trim() ? fmt.label.trim() : (fmt.format === 'hardcopy' ? 'Hardcopy' : fmt.format === 'zip' ? 'Audiobook' : fmt.format.toUpperCase()) }}</span>
										<component :is="fmt.format === 'hardcopy' ? Truck : Download" :size="13"
											:class="selectedFormatId === fmt.id ? 'text-[#C25E00]' : 'text-slate-400'" />
									</div>
									<span class="text-[9.5px] text-[#5F6964] block leading-tight font-mono">
										<template v-if="fmt.format === 'hardcopy'">
											{{ `${fmt.stock || 0} in stock` }}
										</template>
										<template v-else>
											{{ formatFileSize(fmt.file_size_bytes) }}
										</template>
									</span>
								</div>

								<div
									class="pt-2 mt-2 border-t border-slate-200/60 flex items-center justify-between gap-1 font-mono text-xs">
									<span class="font-extrabold"
										:class="selectedFormatId === fmt.id ? 'text-[#B84A00]' : 'text-[#141E1A]'">
										{{ formatCurrency(fmt.price) }}
									</span>
									<span v-if="fmt.compare_at_price && fmt.compare_at_price > fmt.price"
										class="text-[10px] text-slate-400 line-through opacity-70">
										{{ formatCurrency(fmt.compare_at_price) }}
									</span>
								</div>
							</label>
						</div>
					</div>

					<!-- Quantity & Purchase Action with Instant In-Place Feedback -->
					<div class="pt-3 flex items-center gap-3">
						<div v-if="isPhysicalHardcopy" class="space-y-1">
							<span class="text-[9px] font-bold text-[#5F6964] uppercase block font-mono">Qty</span>
							<QuantityStepper v-model="quantity" />
						</div>

						<button type="button"
							class="flex-1 font-sans font-bold text-xs uppercase py-3.5 px-6 rounded-xl shadow-medium hover:shadow-high transition-all cursor-pointer flex items-center justify-center gap-2 active:scale-[0.98]"
							:class="isRecentlyAdded
                ? 'bg-emerald-600 text-white'
                : 'bg-gradient-to-b from-[#F07514] via-[#E86C0E] to-[#D85F06] hover:from-[#E86C0E] hover:to-[#C85202] text-white'"
							@click="handleAddToCart">
							<Check v-if="isRecentlyAdded" :size="16" class="stroke-[3]" />
							<ShoppingBag v-else :size="15" />
							<span>{{ addToCartButtonLabel }}</span>
						</button>
					</div>

					<!-- Reassurance Notice -->
					<div class="flex items-center gap-2 text-xs text-[#5F6964] pt-1">
						<CheckCircle2 :size="14" class="text-emerald-700 flex-shrink-0" />
						<span>{{ formatNoticeText }}</span>
					</div>

					<!-- Description -->
					<div v-if="book.description"
						class="pt-4 border-t border-slate-200/80 space-y-1.5 text-xs text-[#5F6964] leading-relaxed"
						v-html="book.description" />
				</div>
			</div>
			<!-- You May Also Like -->
			<section v-if="suggestions.length" class="space-y-3 pt-2" aria-label="Recommended books">
				<div class="flex items-center justify-between gap-3">
					<h2 class="font-display text-base sm:text-lg font-bold text-[#141E1A] leading-tight">
						You May Also Like
					</h2>
					<NuxtLink to="/#catalog-results"
						class="text-[11px] font-mono font-bold uppercase tracking-wider text-[#E8750D] hover:underline shrink-0">
						View all
					</NuxtLink>
				</div>

				<div ref="suggestionRail" class="flex gap-2.5 sm:gap-3 overflow-x-auto rail-scroll pb-2 snap-x snap-proximity overscroll-x-contain [-webkit-overflow-scrolling:touch] -mx-4 px-4 sm:-mx-6 sm:px-6 focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#E8750D]/60 rounded-lg" tabindex="0" role="region" aria-label="Recommended books, scrollable — use arrow keys or mouse wheel" style="touch-action: pan-x pan-y;" @wheel="onRailWheel" @keydown="onRailKeydown">
					<div v-for="suggestion in suggestions" :key="suggestion.id"
						class="w-[min(78vw,248px)] sm:w-[calc((100%-0.75rem)/2)] md:w-[calc((100%-1.5rem)/3)] flex-shrink-0 snap-start">
						<ShelfBookCard :book="suggestion" class="h-full" />
					</div>
				</div>
			</section>
		</main>

		<CartDrawer />
		<ToastContainer />
	</div>
</template>