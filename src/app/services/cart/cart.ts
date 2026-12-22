import { Injectable, computed, inject, signal } from '@angular/core';
import { Observable, forkJoin, of } from 'rxjs';
import { catchError, map } from 'rxjs/operators';
import { ProductOffer } from '../../models/product/product.model';
import { chargedUnitPrice } from '../../models/sale/sale.model';
import { SaleService } from '../sale/sale';

export interface CartItem {
  offerId: string;
  productId: number;
  distributorDni?: string;
  distributorId?: string;
  distributorName: string;
  description: string;
  price: number;
  imageUrl?: string | null;
  qty: number;
  zone?: {
    id: number;
    name: string;
    isHeadquarters?: boolean;
  } | null;
}

export interface DistributorGroup {
  dni?: string;
  distributorId?: string;
  name: string;
  zone?: CartItem['zone'];
  items: CartItem[];
  subtotal: number;
}

export interface CheckoutResult {
  distributor: DistributorGroup;
  success: boolean;
  saleId?: number;
  error?: string;
}

type SavedSelection = Pick<CartItem, 'offerId' | 'qty'>;
const CART_KEY = 'cart.v2';
const PUBLIC_OFFER_ID = /^[1-9]\d*-[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;

function cartItem(offer: ProductOffer, qty: number): CartItem {
  return {
    offerId: offer.offerId,
    productId: offer.productId,
    ...(offer.distributorId
      ? { distributorId: offer.distributorId }
      : { distributorDni: offer.distributorDni }),
    distributorName: offer.distributorName,
    description: offer.description,
    price: offer.price,
    imageUrl: offer.imageUrl,
    qty,
    zone: offer.zone,
  };
}

function cartTotal(items: CartItem[]): number {
  return items.reduce((cents, item) => cents + Math.round(item.price * 100) * item.qty, 0) / 100;
}

/**
 * Fuente única de verdad del carrito: estado, persistencia, agrupación por
 * distribuidor y armado/envío del checkout. Los componentes solo deben
 * delegar acá en vez de reimplementar esta lógica.
 */
@Injectable({ providedIn: 'root' })
export class CartService {
  private readonly saleSrv = inject(SaleService);
  private accountId: string | null = null;
  private pending: SavedSelection[] = [];
  private readonly itemsSig = signal<CartItem[]>([]);
  readonly items = this.itemsSig.asReadonly();

  readonly count = computed(() => this.itemsSig().reduce((n, it) => n + it.qty, 0));
  readonly total = computed(() => cartTotal(this.itemsSig()));

  readonly distributorGroups = computed<DistributorGroup[]>(() => {
    const grouped = new Map<string, CartItem[]>();
    for (const item of this.itemsSig()) {
      const key = item.distributorId ?? item.distributorDni;
      if (!key) continue;
      const list = grouped.get(key);
      if (list) list.push(item);
      else grouped.set(key, [item]);
    }
    return Array.from(grouped.values()).map((items) => ({
      dni: items[0].distributorDni,
      distributorId: items[0].distributorId,
      name: items[0].distributorName,
      zone: items[0].zone,
      items,
      subtotal: cartTotal(items),
    }));
  });

  readonly hasMultipleDistributors = computed(() => this.distributorGroups().length > 1);

  // La cuenta se confirma con la API antes de leer la selección de esta pestaña.
  setAccount(accountId: string | null): void {
    if (accountId && this.accountId === accountId) return;
    this.itemsSig.set([]);
    this.pending = [];
    this.accountId = accountId;
    try {
      localStorage.removeItem('cart.v1');
      const saved = sessionStorage.getItem(CART_KEY);
      if (accountId && saved) {
        const parsed = JSON.parse(saved);
        if (parsed?.accountId === accountId && Array.isArray(parsed.items)) {
          this.pending = parsed.items.filter((item: SavedSelection) =>
            typeof item?.offerId === 'string' && PUBLIC_OFFER_ID.test(item.offerId) &&
            Number.isSafeInteger(item.qty) && item.qty > 0
          );
        }
      }
    } catch {
      // Un navegador con el almacenamiento bloqueado puede usar el carrito en memoria.
    }
    this.persist();
  }

  add(offer: ProductOffer): void {
    const items = this.itemsSig();
    const idx = items.findIndex(item => item.offerId === offer.offerId);
    if (idx >= 0) {
      const updated = [...items];
      updated[idx] = cartItem(offer, items[idx].qty + 1);
      this.itemsSig.set(updated);
    } else {
      this.itemsSig.set([...items, cartItem(offer, 1)]);
    }
    this.persist();
  }

  syncPrices(offers: ProductOffer[]): boolean {
    // Precios, nombres y disponibilidad siempre provienen del catálogo actual.
    if (this.pending.length) {
      const quantities = new Map(this.pending.map(item => [item.offerId, item.qty]));
      const restored: CartItem[] = [];
      for (const offer of offers) {
        const qty = quantities.get(offer.offerId);
        if (qty && offer.distributorId) restored.push(cartItem(offer, qty));
      }
      this.pending = [];
      this.itemsSig.set(restored);
      this.persist();
    }
    const prices = new Map(offers.map(offer => [offer.offerId, offer.price]));
    const current = this.itemsSig();
    const updated = current.map(item => {
      const price = prices.get(item.offerId);
      return price === undefined || price === item.price ? item : { ...item, price };
    });

    if (updated.every((item, index) => item === current[index])) return false;
    this.itemsSig.set(updated);
    this.persist();
    return true;
  }

  inc(offerId: string): void {
    this.itemsSig.set(
      this.itemsSig().map((it) => (it.offerId === offerId ? { ...it, qty: it.qty + 1 } : it))
    );
    this.persist();
  }

  dec(offerId: string): void {
    const items = this.itemsSig()
      .map((it) => (it.offerId === offerId ? { ...it, qty: it.qty - 1 } : it))
      .filter((it) => it.qty > 0);
    this.itemsSig.set(items);
    this.persist();
  }

  remove(offerId: string): void {
    this.itemsSig.set(this.itemsSig().filter((it) => it.offerId !== offerId));
    this.persist();
  }

  clear(): void {
    this.pending = [];
    this.itemsSig.set([]);
    this.persist();
  }

  /**
   * Arma un pedido por cada distribuidor presente en el carrito y los
   * envía en paralelo. No limpia el carrito: eso lo decide quien llama
   * según el resultado (puede haber compras parciales fallidas).
   */
  checkout(clientDni: string): Observable<CheckoutResult[]> {
    const requests = this.distributorGroups().map((group) =>
      this.saleSrv
        .createSale({
          ...(group.distributorId
            ? { distributorId: group.distributorId }
            : { clientDni, distributorDni: group.dni }),
          details: group.items.map((it) => ({ productId: it.productId, quantity: it.qty })),
        })
        .pipe(
          map((response): CheckoutResult => {
            const sale = response.data;
            const confirmedPrices = new Map(
              sale?.details?.map(detail => [detail.product?.id ?? detail.productId, chargedUnitPrice(detail)])
            );
            const items = group.items.map(item => ({
              ...item,
              price: confirmedPrices.get(item.productId) ?? item.price,
            }));
            return {
              distributor: {
                ...group,
                items,
                subtotal: sale?.amount ?? sale?.saleAmount ?? sale?.total ?? cartTotal(items),
              },
              success: true,
              saleId: sale?.id,
            };
          }),
          catchError((error) =>
            of<CheckoutResult>({
              distributor: group,
              success: false,
              error: error?.error?.message || error?.message || 'Error desconocido',
            })
          )
        )
    );
    return forkJoin(requests);
  }

  private persist(): void {
    const selected = this.itemsSig().filter(item => item.distributorId && PUBLIC_OFFER_ID.test(item.offerId));
    const items = [...this.pending, ...selected].map(({ offerId, qty }) => ({ offerId, qty }));
    try {
      if (this.accountId && items.length) {
        sessionStorage.setItem(CART_KEY, JSON.stringify({ accountId: this.accountId, items }));
      } else {
        sessionStorage.removeItem(CART_KEY);
      }
    } catch {
      // La selección permanece en memoria si falla el almacenamiento de la pestaña.
    }
  }
}
