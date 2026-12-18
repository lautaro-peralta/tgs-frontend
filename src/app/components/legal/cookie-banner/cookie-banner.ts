// src/app/components/legal/cookie-banner/cookie-banner.ts
import { Component, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterLink } from '@angular/router';
import { TranslateModule } from '@ngx-translate/core';

const CONSENT_KEY = 'cookieConsent';

@Component({
  selector: 'app-cookie-banner',
  standalone: true,
  imports: [CommonModule, RouterLink, TranslateModule],
  templateUrl: './cookie-banner.html',
  styleUrls: ['./cookie-banner.scss'],
})
export class CookieBannerComponent {
  readonly visible = signal(false);

  constructor() {
    this.visible.set(!this.hasDismissedNotice());
  }

  private hasDismissedNotice(): boolean {
    try {
      const saved = localStorage.getItem(CONSENT_KEY);
      return saved === 'dismissed' || saved === 'accepted' || saved === 'declined';
    } catch {
      // localStorage puede no estar disponible (SSR, navegación privada estricta, etc.)
      return true;
    }
  }

  dismiss(): void {
    try {
      localStorage.setItem(CONSENT_KEY, 'dismissed');
    } catch {
      // La app sigue disponible con almacenamiento bloqueado.
    }
    this.visible.set(false);
  }
}
