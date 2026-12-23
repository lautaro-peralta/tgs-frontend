import { afterNextRender, DestroyRef, Directive, ElementRef, inject, NgZone } from '@angular/core';

@Directive({ selector: 'canvas[ambientLight]' })
export class AmbientLight {
  private readonly canvas = inject<ElementRef<HTMLCanvasElement>>(ElementRef).nativeElement;
  private readonly zone = inject(NgZone);
  private readonly destroy = inject(DestroyRef);

  constructor() {
    afterNextRender(() => this.zone.runOutsideAngular(() => this.mount()));
  }

  private async mount() {
    const canvas = this.canvas;
    // Static CSS lighting is always available, including on devices without WebGL.
    if (!window.WebGL2RenderingContext || !window.ResizeObserver) return;
    const module = await import('./particle-rays').catch(() => null);
    if (!module || this.destroy.destroyed) return;

    const events = new AbortController();
    const { signal } = events;
    let stop: (() => void) | undefined;
    const start = () => {
      stop = module.paintBackground(canvas);
    };
    canvas.addEventListener('webglcontextlost', event => {
      event.preventDefault();
      stop?.();
      stop = undefined;
    }, { signal });
    canvas.addEventListener('webglcontextrestored', start, { signal });
    this.destroy.onDestroy(() => {
      events.abort();
      stop?.();
    });
    start();
  }
}
