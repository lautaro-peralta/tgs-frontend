import { HttpEvent, HttpInterceptorFn, HttpResponse } from '@angular/common/http';
import { filter, forkJoin, map, of, switchMap } from 'rxjs';

/** Máximo de elementos por página que acepta el backend */
const PAGE_SIZE = 100;

interface ListBody {
  data: unknown[];
  meta: { total: number; hasNextPage: boolean };
}

function isTruncatedList(body: unknown): body is ListBody {
  const list = body as Partial<ListBody> | null;
  return Array.isArray(list?.data) && list.meta?.hasNextPage === true && list.meta.total > list.data.length;
}

const isResponse = (event: HttpEvent<unknown>): event is HttpResponse<unknown> => event instanceof HttpResponse;

/**
 * Completa las listas que el backend devuelve cortadas.
 *
 * Las pantallas filtran, ordenan y suman en el navegador, así que necesitan
 * todos los elementos, pero el backend manda 10 si no se le pide otra cosa. Si
 * la respuesta avisa que hay más y el pedido no eligió página, se piden las
 * páginas que hagan falta y se entregan juntas. Las listas cortas no generan
 * ningún pedido extra.
 */
export const fullListInterceptor: HttpInterceptorFn = (req, next) => {
  if (req.method !== 'GET' || req.params.has('page') || req.params.has('limit')) return next(req);

  return next(req).pipe(
    switchMap(event => {
      if (!isResponse(event) || !isTruncatedList(event.body)) return of(event);

      const { body } = event;
      const pages = Array.from({ length: Math.ceil(body.meta.total / PAGE_SIZE) }, (_, i) =>
        next(req.clone({ setParams: { page: String(i + 1), limit: String(PAGE_SIZE) } })).pipe(
          filter(isResponse),
          map(response => (response.body as ListBody).data)
        )
      );

      return forkJoin(pages).pipe(
        map(lists => {
          const data = lists.flat();
          return event.clone({
            body: { ...body, data, meta: { ...body.meta, page: 1, limit: data.length, total: data.length, hasNextPage: false } }
          });
        })
      );
    })
  );
};
