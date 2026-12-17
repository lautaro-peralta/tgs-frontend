import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { fullListInterceptor } from './full-list.interceptor';

describe('fullListInterceptor', () => {
  let http: HttpClient;
  let httpMock: HttpTestingController;

  /** Responde como el backend: `limit` elementos de la página pedida. */
  const pageOf = (total: number, page: number, limit: number) => {
    const all = Array.from({ length: total }, (_, i) => i + 1);
    return {
      success: true,
      data: all.slice((page - 1) * limit, page * limit),
      meta: { total, page, limit, hasNextPage: page * limit < total },
    };
  };

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(withInterceptors([fullListInterceptor])), provideHttpClientTesting()],
    });
    http = TestBed.inject(HttpClient);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => httpMock.verify());

  it('should leave a complete list alone', () => {
    let body: any;
    http.get('/api/products').subscribe(b => body = b);
    httpMock.expectOne('/api/products').flush(pageOf(7, 1, 10));
    expect(body.data.length).toBe(7);
  });

  it('should join every page of a truncated list, in order', () => {
    let body: any;
    http.get('/api/products').subscribe(b => body = b);
    httpMock.expectOne('/api/products').flush(pageOf(230, 1, 10));
    for (const page of [3, 1, 2]) {
      httpMock.expectOne(`/api/products?page=${page}&limit=100`).flush(pageOf(230, page, 100));
    }
    expect(body.data.length).toBe(230);
    expect(body.data[0]).toBe(1);
    expect(body.data[229]).toBe(230);
    expect(body.meta.hasNextPage).toBe(false);
  });

  it('should respect a request that chose its page', () => {
    let body: any;
    http.get('/api/sales', { params: { page: 1, limit: 10 } }).subscribe(b => body = b);
    httpMock.expectOne('/api/sales?page=1&limit=10').flush(pageOf(50, 1, 10));
    expect(body.data.length).toBe(10);
  });

  it('should ignore responses that are not lists', () => {
    let body: any;
    http.get('/api/products/1').subscribe(b => body = b);
    httpMock.expectOne('/api/products/1').flush({ success: true, data: { id: 1 } });
    expect(body.data.id).toBe(1);
  });
});
