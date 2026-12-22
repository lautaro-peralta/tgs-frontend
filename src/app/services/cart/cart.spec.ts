import { TestBed } from '@angular/core/testing';
import { HttpClientTestingModule, HttpTestingController } from '@angular/common/http/testing';
import { CartService } from './cart';
import { ProductOffer, productOffers } from '../../models/product/product.model';

describe('CartService', () => {
  let service: CartService;
  let httpMock: HttpTestingController;

  const accountId = '01936e9f-2000-7000-8000-000000000003';
  const publicId = '01936e9f-2000-7000-8000-000000000101';
  const mockOfferA: ProductOffer = {
    offerId: '1-11111111',
    productId: 1,
    description: 'Whisky Premium',
    detail: 'Premium whisky',
    imageUrl: 'whisky.jpg',
    price: 5000,
    stock: 10,
    isIllegal: false,
    distributorDni: '11111111',
    distributorName: 'Distribuidor Norte',
    zone: { id: 1, name: 'Zona Norte', isHeadquarters: false }
  };

  const mockOfferB: ProductOffer = {
    offerId: '2-11111111',
    productId: 2,
    description: 'Wine Malbec',
    detail: 'Argentine wine',
    imageUrl: 'wine.jpg',
    price: 3000,
    stock: 20,
    isIllegal: false,
    distributorDni: '11111111',
    distributorName: 'Distribuidor Norte',
    zone: { id: 1, name: 'Zona Norte', isHeadquarters: false }
  };

  const mockOfferC: ProductOffer = {
    offerId: '3-22222222',
    productId: 3,
    description: 'Vodka Imported',
    detail: 'Imported vodka',
    imageUrl: 'vodka.jpg',
    price: 4500,
    stock: 15,
    isIllegal: false,
    distributorDni: '22222222',
    distributorName: 'Distribuidor Sur',
    zone: { id: 2, name: 'Zona Sur', isHeadquarters: true }
  };

  const publicOffer: ProductOffer = {
    ...mockOfferA,
    offerId: `1-${publicId}`,
    distributorId: publicId,
  };

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [HttpClientTestingModule],
      providers: [CartService]
    });
    service = TestBed.inject(CartService);
    httpMock = TestBed.inject(HttpTestingController);

    localStorage.clear();
    sessionStorage.clear();
    service.setAccount(accountId);
  });

  afterEach(() => {
    httpMock.verify();
    sessionStorage.clear();
    localStorage.clear();
  });

  describe('Service Initialization', () => {
    it('should be created', () => {
      expect(service).toBeTruthy();
    });

    it('should initialize with empty cart', () => {
      expect(service.items()).toEqual([]);
    });

    it('should initialize with count 0', () => {
      expect(service.count()).toBe(0);
    });

    it('should initialize with total 0', () => {
      expect(service.total()).toBe(0);
    });

    it('discards a legacy cart whose owner is unknown', () => {
      localStorage.setItem('cart.v1', JSON.stringify([{ ...mockOfferA, qty: 2 }]));
      const fresh = TestBed.runInInjectionContext(() => new CartService());
      fresh.setAccount(accountId);
      fresh.syncPrices([mockOfferA]);
      expect(fresh.items()).toEqual([]);
      expect(localStorage.getItem('cart.v1')).toBeNull();
    });

    it('restores only the matching account and current catalog values after a page reload', () => {
      sessionStorage.setItem('cart.v2', JSON.stringify({
        accountId,
        items: [{ offerId: publicOffer.offerId, qty: 2, price: 1, distributorDni: '99999999' }],
      }));
      const fresh = TestBed.runInInjectionContext(() => new CartService());
      fresh.setAccount(accountId);
      expect(fresh.items()).toEqual([]);
      fresh.syncPrices([{ ...publicOffer, price: 52.5 }]);
      expect(fresh.count()).toBe(2);
      expect(fresh.total()).toBe(105);
      expect(fresh.items()[0].distributorDni).toBeUndefined();
      expect(JSON.parse(sessionStorage.getItem('cart.v2')!).items).toEqual([
        { offerId: publicOffer.offerId, qty: 2 },
      ]);
    });

    it('clears the basket on account switch and sign out', () => {
      service.add(publicOffer);
      service.setAccount('another-account');
      expect(service.count()).toBe(0);
      expect(sessionStorage.getItem('cart.v2')).toBeNull();
      service.add(publicOffer);
      service.setAccount(null);
      expect(service.count()).toBe(0);
      expect(sessionStorage.getItem('cart.v2')).toBeNull();
    });

    it('discards corrupted selections including invalid quantities and legacy identifiers', () => {
      for (const raw of ['invalid json', JSON.stringify({
        accountId,
        items: [
          { offerId: publicOffer.offerId, qty: -1 },
          { offerId: publicOffer.offerId, qty: 1.2 },
          { offerId: mockOfferA.offerId, qty: 2 },
          null,
        ],
      })]) {
        sessionStorage.setItem('cart.v2', raw);
        const fresh = TestBed.runInInjectionContext(() => new CartService());
        fresh.setAccount(accountId);
        fresh.syncPrices([publicOffer, mockOfferA]);
        expect(fresh.items()).toEqual([]);
        expect(sessionStorage.getItem('cart.v2')).toBeNull();
      }
    });
  });

  describe('add()', () => {
    it('should add a new offer to the cart', () => {
      service.add(mockOfferA);

      expect(service.items().length).toBe(1);
      expect(service.items()[0]).toEqual({
        offerId: '1-11111111',
        productId: 1,
        distributorDni: '11111111',
        distributorName: 'Distribuidor Norte',
        description: 'Whisky Premium',
        price: 5000,
        imageUrl: 'whisky.jpg',
        qty: 1,
        zone: { id: 1, name: 'Zona Norte', isHeadquarters: false }
      });
    });

    it('should increment quantity if the same offer already exists', () => {
      service.add(mockOfferA);
      service.add(mockOfferA);

      expect(service.items().length).toBe(1);
      expect(service.items()[0].qty).toBe(2);
    });

    it('should treat the same product from different distributors as separate offers', () => {
      const sameProductOtherDistributor: ProductOffer = {
        ...mockOfferA,
        offerId: '1-22222222',
        distributorDni: '22222222',
        distributorName: 'Distribuidor Sur'
      };

      service.add(mockOfferA);
      service.add(sameProductOtherDistributor);

      expect(service.items().length).toBe(2);
    });

    it('keeps legacy offers in memory and saves only opaque offer IDs and quantities per tab', () => {
      service.add(mockOfferB);
      service.add(publicOffer);
      expect(localStorage.getItem('cart.v1')).toBeNull();
      expect(JSON.parse(sessionStorage.getItem('cart.v2')!)).toEqual({
        accountId,
        items: [{ offerId: publicOffer.offerId, qty: 1 }],
      });
    });

    it('should update count and total when adding offers', () => {
      service.add(mockOfferA); // 5000
      service.add(mockOfferB); // 3000

      expect(service.count()).toBe(2);
      expect(service.total()).toBe(8000);
    });
  });

  describe('inc()', () => {
    beforeEach(() => service.add(mockOfferA));

    it('should increment quantity for the given offer', () => {
      service.inc('1-11111111');

      expect(service.items()[0].qty).toBe(2);
      expect(service.total()).toBe(10000);
    });

    it('should do nothing if the offer is not in the cart', () => {
      service.inc('non-existent');

      expect(service.items()[0].qty).toBe(1);
    });
  });

  describe('dec()', () => {
    it('should decrement quantity for the given offer', () => {
      service.add(mockOfferA);
      service.inc('1-11111111'); // qty = 2

      service.dec('1-11111111');

      expect(service.items()[0].qty).toBe(1);
    });

    it('should remove the offer once quantity reaches 0', () => {
      service.add(mockOfferA); // qty = 1

      service.dec('1-11111111');

      expect(service.items().length).toBe(0);
    });
  });

  describe('remove()', () => {
    it('should remove the offer by offerId', () => {
      service.add(mockOfferA);
      service.add(mockOfferB);

      service.remove('1-11111111');

      expect(service.items().length).toBe(1);
      expect(service.items()[0].offerId).toBe('2-11111111');
    });
  });

  describe('clear()', () => {
    it('should empty the cart and reset count/total', () => {
      service.add(mockOfferA);
      service.add(mockOfferB);

      service.clear();

      expect(service.items().length).toBe(0);
      expect(service.count()).toBe(0);
      expect(service.total()).toBe(0);

      expect(sessionStorage.getItem('cart.v2')).toBeNull();
    });
  });

  describe('distributorGroups', () => {
    it('should group items from the same distributor into a single group', () => {
      service.add(mockOfferA);
      service.add(mockOfferB);

      const groups = service.distributorGroups();

      expect(groups.length).toBe(1);
      expect(groups[0].dni).toBe('11111111');
      expect(groups[0].items.length).toBe(2);
      expect(groups[0].subtotal).toBe(8000);
    });

    it('should create separate groups per distributor', () => {
      service.add(mockOfferA); // Norte
      service.add(mockOfferC); // Sur

      const groups = service.distributorGroups();

      expect(groups.length).toBe(2);
      expect(groups.map(g => g.dni).sort()).toEqual(['11111111', '22222222']);
    });

    it('should be empty when the cart is empty', () => {
      expect(service.distributorGroups()).toEqual([]);
    });
  });

  describe('hasMultipleDistributors', () => {
    it('should be false with a single distributor', () => {
      service.add(mockOfferA);
      service.add(mockOfferB);

      expect(service.hasMultipleDistributors()).toBeFalse();
    });

    it('should be true with more than one distributor', () => {
      service.add(mockOfferA);
      service.add(mockOfferC);

      expect(service.hasMultipleDistributors()).toBeTrue();
    });
  });

  it('uses each distributor price, including zero and the base fallback', () => {
    const offers = productOffers([{
      id: 1,
      description: 'Whisky',
      price: 45,
      stock: 10,
      isIllegal: false,
      distributors: [
        { dni: '11111111', name: 'Norte', price: 52.5 },
        { dni: '22222222', name: 'Sur', price: null },
        { dni: '33333333', name: 'Oeste', price: 0 },
      ],
    }]);

    expect(offers.map(offer => offer.price)).toEqual([52.5, 45, 0]);
    offers.forEach(offer => service.add(offer));
    expect(service.total()).toBe(97.5);
  });

  it('refreshes the unit price of a saved offer without changing quantity or other groups', () => {
    service.add(mockOfferA);
    service.add(mockOfferA);
    service.add(mockOfferC);

    expect(service.syncPrices([{ ...mockOfferA, price: 52.5 }, mockOfferC])).toBeTrue();
    expect(service.items()[0]).toEqual(jasmine.objectContaining({ qty: 2, price: 52.5 }));
    expect(service.distributorGroups().map(group => group.subtotal)).toEqual([105, mockOfferC.price]);
    expect(localStorage.getItem('cart.v1')).toBeNull();
    expect(service.syncPrices([{ ...mockOfferA, price: 52.5 }, mockOfferC])).toBeFalse();
  });

  describe('checkout()', () => {
    it('uses distributorId and the authenticated account for a self-service sale', () => {
      const [offer] = productOffers([{
        id: 1, description: 'Whisky', price: 45, stock: 10, isIllegal: false,
        distributors: [{ publicId, name: 'Norte', price: 52.5 }],
      }]);
      expect(offer.offerId).toBe(publicOffer.offerId);
      service.add(offer);
      service.checkout('12345678').subscribe();
      const req = httpMock.expectOne('/api/sales');
      expect(req.request.body.distributorId).toBe(publicId);
      expect(req.request.body.distributorDni).toBeUndefined();
      expect(req.request.body.clientDni).toBeUndefined();
      expect(req.request.body.details).toEqual([{ productId: 1, quantity: 1 }]);
      req.flush({ success: true, data: { id: 5 } });
    });

    it('should create one sale per distributor and report success', () => {
      service.add(mockOfferA); // Distribuidor Norte
      service.add(mockOfferC); // Distribuidor Sur

      let results: any[] | undefined;
      service.checkout('12345678').subscribe(r => (results = r));

      const reqs = httpMock.match('/api/sales');
      expect(reqs.length).toBe(2);

      reqs.forEach(req => {
        expect(req.request.method).toBe('POST');
        expect(req.request.body.clientDni).toBe('12345678');
        const dni = req.request.body.distributorDni;
        req.flush({ success: true, message: 'ok', data: { id: dni === '11111111' ? 100 : 200 } });
      });

      expect(results?.length).toBe(2);
      expect(results?.every(r => r.success)).toBeTrue();
    });

    it('uses the server-confirmed amount and unit price in the receipt', () => {
      service.add(mockOfferA);
      service.add(mockOfferA);

      let subtotal: number | undefined;
      let price: number | undefined;
      service.checkout('12345678').subscribe(([result]) => {
        subtotal = result.distributor.subtotal;
        price = result.distributor.items[0].price;
      });

      httpMock.expectOne('/api/sales').flush({
        success: true,
        data: {
          id: 5,
          amount: 105,
          details: [{ product: { id: mockOfferA.productId, unitPrice: 52.5 }, quantity: 2, subtotal: 105 }],
        },
      });
      expect(subtotal).toBe(105);
      expect(price).toBe(52.5);
    });

    it('should report partial failure when one distributor request fails', () => {
      service.add(mockOfferA);
      service.add(mockOfferC);

      let results: any[] | undefined;
      service.checkout('12345678').subscribe(r => (results = r));

      const reqs = httpMock.match('/api/sales');
      reqs[0].flush({ success: true, message: 'ok', data: { id: 1 } });
      reqs[1].flush({ message: 'Distribuidor sin stock' }, { status: 400, statusText: 'Bad Request' });

      expect(results?.filter(r => r.success).length).toBe(1);
      expect(results?.filter(r => !r.success).length).toBe(1);
      expect(results?.find(r => !r.success)?.error).toBe('Distribuidor sin stock');
    });

    it('should not clear the cart by itself (caller decides)', () => {
      service.add(mockOfferA);

      service.checkout('12345678').subscribe();

      const req = httpMock.expectOne('/api/sales');
      req.flush({ success: true, message: 'ok', data: { id: 1 } });

      expect(service.items().length).toBe(1);
    });
  });
});
