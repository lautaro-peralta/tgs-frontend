/**
 * Componente raíz de la aplicación
 * 
 * Este componente es el punto de entrada principal de la aplicación Angular.
 * Se encarga de la inicialización de servicios críticos como autenticación
 * e internacionalización, y proporciona la estructura base de la aplicación.
 */
import { Component, OnInit, inject } from '@angular/core';
import { AmbientLight } from './shared/background/ambient-light';
import { RouterOutlet } from '@angular/router';
import { CommonModule } from '@angular/common';
import { AuthService } from './services/auth/auth';
import { I18nService } from './services/i18n/i18n';
import { NavbarComponent } from './components/navbar/navbar';
import { AuthTransitionService } from './services/ui/auth-transition';
import { NavigationStateService } from './services/ui/navigation-state';
import { LoggerService } from './services/logger/logger';
import { FooterComponent } from './shared/footer/footer';
import { CookieBannerComponent } from './components/legal/cookie-banner/cookie-banner';
import { ToastContainerComponent } from './shared/components/toast-container/toast-container';
import { TranslateModule } from '@ngx-translate/core';
/**
 * Componente raíz de la aplicación
 * 
 * Configurado como standalone component, incluye:
 * - RouterOutlet para navegación entre rutas
 * - NavbarComponent para navegación global
 * - Inicialización de servicios críticos
 */
@Component({
  selector: 'app-root',
  standalone: true,
  imports: [CommonModule, AmbientLight, RouterOutlet, NavbarComponent, FooterComponent, CookieBannerComponent, ToastContainerComponent, TranslateModule],
  templateUrl: './app.html',
  styleUrls: ['./app.scss']
})
export class AppComponent implements OnInit {
  readonly auth = inject(AuthService);
  private readonly i18n = inject(I18nService);
  readonly transition = inject(AuthTransitionService);
  // Inyectado únicamente para inicializar la suscripción a router.events
  // en un solo punto (ver NavigationStateService).
  private readonly navigationState = inject(NavigationStateService);
  private readonly logger = inject(LoggerService);

  /**
   * Inicialización del componente
   * 
   * Se ejecuta una sola vez al cargar la aplicación y se encarga de:
   * - Inicializar el servicio de autenticación para restaurar sesiones
   * - Configurar el idioma actual del sistema de internacionalización
   */
  ngOnInit(): void {
    this.logger.debug('[AppComponent] Initializing, language:', this.i18n.current);

    // Inicializar AuthService para restaurar sesión del usuario si existe
    this.auth.initialize();
  }
}
