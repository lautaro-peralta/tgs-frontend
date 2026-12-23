/**
 * Servicio de autenticación con soporte completo para refresh token
 * 
 * ✅ CARACTERÍSTICAS:
 * - Señales reactivas mejoradas para roles
 * - Refresh automático de tokens via interceptor
 * - Sincronización correcta de estado
 * - Cálculo de profileCompleteness sincronizado con backend
 * - Manejo robusto de errores y sesiones
 */
import { Injectable, inject, signal, computed } from '@angular/core';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Router } from '@angular/router';
import { Observable, BehaviorSubject, ReplaySubject, throwError, of, timer, fromEvent } from 'rxjs';
import { tap, catchError, map, take, timeout } from 'rxjs/operators';
import { Role, User } from '../../models/user/user.model';
import { LoggerService } from '../logger/logger';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { CartService } from '../cart/cart';
import { ToastService } from '../../shared/services/toast.service';

const API_URL = '';
const SESSION_HINT = 'garrsys.session';

export interface AuthResponse {
  success: boolean;
  message: string;
  data: User;
  meta: {
    timestamp: string;
    statusCode: number;
  };
}

export interface LoginRequest {
  email: string;
  password: string;
}

export interface RegisterRequest {
  username: string;
  email: string;
  password: string;
}

@Injectable({
  providedIn: 'root'
})
export class AuthService {
  // ============================================================================
  // PROPIEDADES PRIVADAS
  // ============================================================================
  
  private readonly http = inject(HttpClient);
  private readonly router = inject(Router);
  private readonly logger = inject(LoggerService);
  private readonly cart = inject(CartService);
  readonly profilePhoto = signal<string | null>(null);
  
  /** Marca temporal del último sync exitoso con el backend */
  private _lastSyncAt = 0;
  private sessionGeneration = 0;
  
  /** Timer para auto-refresh del token */
  private _refreshTimer?: any;
  /** Timer para aviso de fin de sesión */
  private _warningTimer?: any;
  /** ID del toast de aviso activo */
  private _warningToastId: number | null = null;

  // ============================================================================
  // SEÑALES Y ESTADO REACTIVO
  // ============================================================================
  
  /** Estado del usuario usando Angular Signals */
  private readonly userSignal = signal<User | null>(null);

  /** Usuario en modo solo lectura */
  readonly user = this.userSignal.asReadonly();
  
  /** Verifica si el usuario está autenticado */
  readonly isAuthenticated = computed(() => this.userSignal() !== null);
  
  /** Roles actuales del usuario */
  readonly currentRoles = computed(() => this.userSignal()?.roles ?? []);

  /** Completitud del perfil sincronizada con el backend */
  readonly profileCompleteness = computed(() => {
    const user = this.userSignal();
    if (!user) return 0;

    // PRIORIDAD 1: Usar el valor del backend si existe
    if ((user as any).profileCompleteness !== undefined) {
      return (user as any).profileCompleteness;
    }

    // FALLBACK: Calcular manualmente (coincide con backend)
    let completeness = 25; // Base por tener una cuenta

    if ((user as any).isVerified) {
      completeness += 25; // +25% por verificación del admin
    }

    if ((user as any).hasPersonalInfo) {
      completeness += 50; // +50% por datos personales completos
    }

    return Math.min(completeness, 100);
  });

  /** Indica si tiene información personal completa */
  readonly hasPersonalInfo = computed(() => (this.userSignal() as any)?.hasPersonalInfo ?? false);

  /** Indica si el email está verificado */
  readonly emailVerified = computed(() => this.userSignal()?.emailVerified ?? false);

  /** Indica si está verificado por un admin */
  readonly isVerified = computed(() => (this.userSignal() as any)?.isVerified ?? false);

  /** Indica si puede solicitar verificación */
  readonly canRequestVerification = computed(() => {
    const user = this.userSignal();
    if (!user) return false;

    const hasEmail = !!user.emailVerified;
    const hasPersonal = !!(user as any).hasPersonalInfo;
    const notVerified = !(user as any).isVerified;

    return hasEmail && hasPersonal && notVerified;
  });

  // BehaviorSubject para compatibilidad con código legacy
  private userSubject = new BehaviorSubject<User | null>(null);
  public user$ = this.userSubject.asObservable();
  
  private readonly sessionRestoredSubject = new ReplaySubject<void>(1);
  /** Emite cuando terminó el intento de restaurar la sesión al cargar, haya o no usuario */
  readonly sessionRestored$ = this.sessionRestoredSubject.asObservable();

  private toast = inject(ToastService);

  // ============================================================================
  // CONSTRUCTOR
  // ============================================================================
  
  constructor() {
    if (typeof window !== 'undefined') {
      fromEvent<StorageEvent>(window, 'storage').pipe(takeUntilDestroyed()).subscribe(event => {
        if (event.key === SESSION_HINT && event.newValue === null) {
          this.forgetAccount();
          void this.router.navigate(['/']);
        }
      });
    }
  }

  // ============================================================================
  // MÉTODOS PÚBLICOS - INICIALIZACIÓN
  // ============================================================================
  
  /**
   * Inicializa el estado de autenticación al cargar la aplicación
   * Intenta restaurar la sesión usando el refresh token existente
   */
  hasSessionHint(): boolean {
    try {
      return localStorage.getItem(SESSION_HINT) === '1';
    } catch {
      return false;
    }
  }

  private clearLegacyStorage(): boolean {
    const staleKeys = ['auth_user', 'auth_token', 'pendingAuth', 'emailVerificationEvent', 'cart.v1'];
    try {
      for (const key of staleKeys) sessionStorage.removeItem(key);
    } catch {
      // localStorage puede seguir disponible aunque se bloquee sessionStorage.
    }
    try {
      const previousUser = localStorage.getItem('auth_user') !== null;
      for (const key of staleKeys) {
        localStorage.removeItem(key);
      }
      // Versiones anteriores mezclaban fotos de perfil e imágenes de productos.
      const images = localStorage.getItem('product.imageMap.v1');
      if (images?.includes('profile-photo-')) {
        localStorage.removeItem('product.imageMap.v1');
        const products = Object.entries(JSON.parse(images)).filter(([key]) => /^\d+$/.test(key));
        if (products.length) {
          localStorage.setItem('product.imageMap.v1', JSON.stringify(Object.fromEntries(products)));
        }
      }
      return previousUser;
    } catch {
      return false;
    }
  }

  private rememberSession(active: boolean): void {
    try {
      if (active) localStorage.setItem(SESSION_HINT, '1');
      else localStorage.removeItem(SESSION_HINT);
    } catch {
      // El navegador puede restringir localStorage aun con cookies habilitadas.
    }
  }

  public initialize(): void {
    const hadSession = this.clearLegacyStorage() || this.hasSessionHint();
    const generation = this.sessionGeneration;
    this.me().pipe(
      // El access token dura 15 minutos. Si venció pero hubo una sesión,
      // el refresh token todavía puede recuperarla.
      catchError(err => hadSession && err.status === 401 ? this.refresh() : throwError(() => err))
    ).subscribe({
      next: () => {
        if (generation === this.sessionGeneration) {
          this.rememberSession(true);
          this.scheduleTokenRefresh();
        }
        this.sessionRestoredSubject.next();
      },
      error: err => {
        if (generation === this.sessionGeneration && err.status === 401) this.endSession(false);
        this.sessionRestoredSubject.next();
      }
    });
  }

  // ============================================================================
  // MÉTODOS PÚBLICOS - AUTENTICACIÓN
  // ============================================================================
  
  /**
   * Inicia sesión con credenciales
   */
  login(credentials: LoginRequest): Observable<User> {
    return this.http.post<AuthResponse>(
      `${API_URL}/api/auth/login`,
      credentials,
      { withCredentials: true }
    ).pipe(
      map(response => response.data),
      tap(user => {
        // Una nueva sesión también descarta los datos de un ingreso previo de la misma cuenta.
        this.endSession(false);
        this.rememberSession(true);
        this.setUser(user);
        this.scheduleTokenRefresh();
        this.forceRefresh();
      }),
      catchError(this.handleError.bind(this))
    );
  }

  /**
   * Registra un nuevo usuario
   */
  register(data: RegisterRequest): Observable<any> {
    return this.http.post<any>(
      `${API_URL}/api/auth/register`,
      data,
      { withCredentials: true }
    ).pipe(
      map(response => response.data || response),
      catchError(this.handleError.bind(this))
    );
  }

  logout(): Observable<void> {
    return this.http.post<void>(
      `${API_URL}/api/auth/logout`,
      {},
      { withCredentials: true }
    ).pipe(
      timeout(5000),
      tap(() => this.endSession()),
      map(() => undefined)
    );
  }

  endSession(redirect = true): void {
    this.forgetAccount();
    this.rememberSession(false);
    if (redirect) void this.router.navigate(['/']);
  }

  private forgetAccount(): void {
    this.sessionGeneration++;
    this.cancelTokenRefresh();
    this.clearLegacyStorage();
    this.setUser(null);
  }

  /**
   * Refresca el access token usando el refresh token
   * NOTA: Este método es llamado automáticamente por el interceptor
   */
  refresh(): Observable<User> {
    const generation = this.sessionGeneration;
    return this.http.post<AuthResponse>(
      `${API_URL}/api/auth/refresh`,
      {},
      { withCredentials: true }
    ).pipe(
      map(response => response.data),
      tap(user => {
        if (generation !== this.sessionGeneration) return;
        this.setUser(user);
        this.dismissSessionWarning();
        this.scheduleTokenRefresh();
      }),
      catchError(err => {
        this.logger.error('[AuthService] Refresh failed', { status: err?.status });
        if (generation === this.sessionGeneration && err.status === 401) {
          this.endSession(false);
        }
        return throwError(() => err);
      })
    );
  }

  notifySessionExpired(): void {
    this.dismissSessionWarning();
    this.toast.show({
      type: 'error',
      title: 'Sesión terminada',
      message: 'Tu sesión ha expirado por seguridad. Por favor, iniciá sesión nuevamente.',
      duration: 5000
    });
  }

  /**
   * Obtiene el usuario actual desde el servidor
   */
  me(): Observable<User> {
    const generation = this.sessionGeneration;
    return this.http.get<AuthResponse>(
      `${API_URL}/api/users/me`,
      { withCredentials: true }
    ).pipe(
      map(response => response.data),
      tap(user => {
        if (generation === this.sessionGeneration) this.setUser(user);
      }),
      catchError(this.handleError.bind(this))
    );
  }

  // ============================================================================
  // MÉTODOS PÚBLICOS - GESTIÓN DE PERFIL
  // ============================================================================
  
  /**
   * Completa el perfil del usuario con información personal
   */
  completeProfile(data: {
    dni: string;
    name: string;
    phone: string;
    address: string;
  }): Observable<User> {
    const generation = this.sessionGeneration;
    return this.http.put<AuthResponse>(
      `${API_URL}/api/users/me/complete-profile`,
      data,
      { withCredentials: true }
    ).pipe(
      map(response => response.data),
      tap(user => {
        if (generation === this.sessionGeneration) this.setUser(user);
      }),
      catchError(this.handleError.bind(this))
    );
  }

  /**
   * Actualiza información personal del usuario (teléfono, dirección)
   */
  updatePersonalInfo(data: { phone?: string; address?: string }): Observable<User> {
    const generation = this.sessionGeneration;
    return this.http.patch<AuthResponse>(
      `${API_URL}/api/users/me/personal-info`,
      data,
      { withCredentials: true }
    ).pipe(
      map(response => response.data),
      tap(user => {
        if (generation === this.sessionGeneration) this.setUser(user);
      }),
      catchError(this.handleError.bind(this))
    );
  }


  // ============================================================================
  // MÉTODOS PÚBLICOS - REFRESH MANUAL
  // ============================================================================
  
  /**
   * Fuerza un refresh de /api/users/me para obtener roles/flags actuales
   * No altera la estética ni el flujo; actualiza las señales en background
   */
  forceRefresh(): void {
    if (!this.isAuthenticated()) return;
    this.me().subscribe({ next: () => {}, error: () => {} });
  }

  /**
   * Refresca el usuario si pasó más de maxAgeMs desde el último sync
   * Útil para reflejar cambios de rol aprobados por un admin sin re-login
   */
  refreshIfStale(maxAgeMs: number = 15000): void {
    if (!this.isAuthenticated()) return;
    const now = Date.now();
    if (now - this._lastSyncAt < maxAgeMs) return;
    this._lastSyncAt = now;
    this.me().subscribe({ next: () => {}, error: () => {} });
  }

  // ============================================================================
  // MÉTODOS PÚBLICOS - VERIFICACIÓN DE ROLES Y PERMISOS
  // ============================================================================
  
  hasRole(role: Role): boolean {
    return this.currentRoles().includes(role);
  }

  hasAnyRole(roles: Role[]): boolean {
    const userRoles = this.currentRoles();
    return roles.some(role => userRoles.includes(role));
  }

  hasAllRoles(roles: Role[]): boolean {
    const userRoles = this.currentRoles();
    return roles.every(role => userRoles.includes(role));
  }

  isAdmin(): boolean {
    return this.hasRole(Role.ADMIN);
  }

  canPurchase(): boolean {
    const user = this.userSignal();
    if (!user) return false;

    // Los admins pueden comprar sin restricciones
    if ((user.roles ?? []).includes(Role.ADMIN)) {
      return true;
    }

    // Usuarios verificados con info personal completa pueden comprar
    const isVerified = !!(user as any).isVerified;
    const hasPersonalInfo = !!(user as any).hasPersonalInfo;

    return isVerified && hasPersonalInfo;
  }

  getPurchaseRequirements(): string[] {
    const user = this.userSignal();
    const requirements: string[] = [];

    if (!user) return requirements;

    if (!(user as any).isVerified) {
      requirements.push('✅ Verificar tu cuenta con un administrador');
    }

    if (!(user as any).hasPersonalInfo) {
      requirements.push('📝 Completar tu información personal (DNI, nombre, teléfono, dirección)');
    }

    return requirements;
  }

  getProfileSuggestions(): string[] {
    const user = this.userSignal();
    const suggestions: string[] = [];

    if (!user) return suggestions;

    if (!user.emailVerified) {
      suggestions.push('✉️ Verifica tu email haciendo clic en el enlace que te enviamos');
    }

    if (!(user as any).hasPersonalInfo) {
      suggestions.push('📝 Completa tu información personal (DNI, nombre, teléfono, dirección)');
    }

    if (!(user as any).isVerified && !(user.roles ?? []).includes(Role.ADMIN)) {
      suggestions.push('ℹ️ Solicita verificación de cuenta para habilitar todas las funciones');
    }

    if (!(user as any).isActive) {
      suggestions.push('⚠️ Tu cuenta está inactiva. Contacta al soporte');
    }

    return suggestions;
  }

  // ============================================================================
  // MÉTODOS PRIVADOS - GESTIÓN DE ESTADO
  // ============================================================================
  
  /**
   * Actualiza el estado del usuario en las señales
   */
  private setUser(user: User | null): void {
    if (!user || this.userSignal()?.id !== user.id) {
      if (user && this.userSignal()) {
        this.sessionGeneration++;
        this.clearLegacyStorage();
      }
      this.profilePhoto.set(null);
      this.cart.setAccount(user?.id ?? null);
    }
    // Forzar nueva referencia para trigger de señales
    const userCopy = user ? { ...user } : null;

    this.userSignal.set(userCopy);
    this.userSubject.next(userCopy);

    this._lastSyncAt = Date.now();
  }

  // ============================================================================
  // MÉTODOS PRIVADOS - AUTO-REFRESH DEL TOKEN
  // ============================================================================
  
  /**
   * Programa un refresh automático del token antes de que expire
   * El access token expira en 15 minutos, refrescamos a los 14 minutos
   */
  private scheduleTokenRefresh(): void {
    // Cancelar timer existente
    this.cancelTokenRefresh();
    
    // Programar nuevo refresh a los 14 minutos (840 segundos)
    // El token expira a los 15 minutos (900 segundos)
    const refreshTime = 14 * 60 * 1000; // 14 minutos en milisegundos

    this._refreshTimer = timer(refreshTime).pipe(take(1)).subscribe(() => {
      this.refresh().subscribe({
        error: (err) => {
          this.logger.error('[AuthService] Auto-refresh failed', { status: err?.status });
          // El interceptor manejará el error y hará logout si es necesario
        }
      });
    });

    // Programar advertencia de expiración a los 13 minutos (1 min antes del refresh programado)
    const warningTime = 13 * 60 * 1000;
    this._warningTimer = timer(warningTime).pipe(take(1)).subscribe(() => {
      // Toast tipo warning sin expiración automática
      this._warningToastId = this.toast.show({
        type: 'warning',
        title: 'Tu sesión está por expirar',
        message: 'Tu sesión terminará de forma segura por inactividad pronto.',
        duration: 0 
      });
    });
  }

  /**
   * Cancela el timer de refresh automático y cualquier toast de aviso
   */
  private cancelTokenRefresh(): void {
    if (this._refreshTimer) {
      this._refreshTimer.unsubscribe();
      this._refreshTimer = undefined;
    }
    if (this._warningTimer) {
      this._warningTimer.unsubscribe();
      this._warningTimer = undefined;
    }
    this.dismissSessionWarning();
  }

  private dismissSessionWarning(): void {
    if (this._warningToastId !== null) {
      this.toast.dismiss(this._warningToastId);
      this._warningToastId = null;
    }
  }

  // ============================================================================
  // MÉTODOS PRIVADOS - MANEJO DE ERRORES
  // ============================================================================
  
  private handleError(error: HttpErrorResponse): Observable<never> {
    let errorMessage = 'Ha ocurrido un error';

    if (error.error instanceof ErrorEvent) {
      errorMessage = `Error: ${error.error.message}`;
    } else {
      if (error.status === 0) {
        errorMessage = 'No se pudo conectar con el servidor. Verifica que el backend esté corriendo.';
      } else if (error.status === 401) {
        errorMessage = 'Credenciales inválidas o sesión expirada';
      } else if (error.status === 403) {
        const code = error.error?.errors?.[0]?.code || error.error?.code;
        if (code === 'EMAIL_VERIFICATION_REQUIRED') {
          errorMessage = 'Debes verificar tu email antes de iniciar sesión. Revisa tu bandeja de entrada.';
        } else {
          errorMessage = error.error?.message || 'No tienes permisos para realizar esta acción';
        }
      } else if (error.status === 409) {
        errorMessage = error.error?.message || 'Conflicto: el recurso ya existe';
      } else if (error.error?.message) {
        errorMessage = error.error.message;
      } else {
        errorMessage = `Error ${error.status}: ${error.statusText}`;
      }
    }

    const normalized: any = {
      status: error.status,
      code: error.error?.errors?.[0]?.code || error.error?.code,
      message: errorMessage
    };

    // ✅ Preservar el email del backend cuando está presente (importante para verificación)
    if (error.error?.email) {
      normalized.email = error.error.email;
    }

    // ✅ Preservar la estructura completa del error para casos especiales
    normalized.error = {
      ...error.error,
      code: normalized.code,
      message: errorMessage
    };

    this.logger.error('[AuthService] HTTP error', { status: error.status, code: normalized.code });
    return throwError(() => normalized);
  }
}

