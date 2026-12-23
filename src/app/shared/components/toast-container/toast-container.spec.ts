import { TestBed } from '@angular/core/testing';
import { TranslateModule } from '@ngx-translate/core';
import { ToastContainerComponent } from './toast-container';
import { NOTIFICATION_ICONS, NotificationType } from '../../../features/inbox/models/notification.model';

describe('Toast icons', () => {
  it('keeps default and custom symbols out of the announced message', () => {
    TestBed.configureTestingModule({ imports: [ToastContainerComponent, TranslateModule.forRoot()] });
    const fixture = TestBed.createComponent(ToastContainerComponent);
    const service = fixture.componentInstance.toastService;
    const root: HTMLElement = fixture.nativeElement;
    try {
      service.show({ type: 'error', message: 'Error de conexión' });
      service.show({
        type: 'success',
        message: 'Solicitud aprobada',
        icon: NOTIFICATION_ICONS[NotificationType.ROLE_REQUEST_APPROVED]
      });
      fixture.detectChanges();

      const icons = root.querySelectorAll('.toast-floating-icon .material-symbols-outlined[aria-hidden="true"]');
      expect(Array.from(icons, node => node.textContent?.trim())).toEqual(['cancel', 'verified']);
      expect(root.querySelector('[role="alert"] .toast-floating-message')?.textContent).toBe('Error de conexión');
      expect(root.querySelector('[role="status"] .toast-floating-message')?.textContent).toBe('Solicitud aprobada');
      const close = root.querySelector<HTMLButtonElement>('[role="alert"] button')!;
      expect(close.getAttribute('aria-label')).toBeTruthy();
      close.click();
      fixture.detectChanges();
      expect(root.querySelector('[role="alert"]')).toBeNull();
    } finally {
      service.clear();
    }
  });
});
