import { Injectable, computed, inject, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, catchError, throwError } from 'rxjs';

export const VERIFICATION_COOLDOWN_SECONDS = 120;

/** Cada formulario mantiene su propia cuenta regresiva. La API controla el plazo real. */
export class VerificationCooldown {
  private timer?: ReturnType<typeof setInterval>;
  readonly seconds = signal(0);
  readonly canResend = computed(() => this.seconds() === 0);

  start(seconds = VERIFICATION_COOLDOWN_SECONDS): void {
    this.clear();
    const deadline = Date.now() + seconds * 1000;
    this.seconds.set(seconds);
    this.timer = setInterval(() => {
      const remaining = Math.ceil((deadline - Date.now()) / 1000);
      if (remaining <= 0) this.clear();
      else this.seconds.set(remaining);
    }, 1000);
  }

  clear(): void {
    clearInterval(this.timer);
    this.timer = undefined;
    this.seconds.set(0);
  }
}

export type VerificationStatusResponse = {
  success: boolean;
  message?: string;
  email?: string;
  verified?: boolean;
  verifiedAt?: string;
  data?: {
    success?: boolean;
    email?: string;
    status?: string; // 'verified' | 'pending' | 'expired'
    verified?: boolean;
    verifiedAt?: string;
    expiresAt?: string;
    createdAt?: string;
  };
  code?: string;
  statusCode?: number;
  errors?: Array<{
    field: string;
    message: string;
    code: string;
  }>;
};

export type ResendResponse = {
  success: boolean;
  message?: string;
  cooldownSeconds?: number;
};

@Injectable({ providedIn: 'root' })
export class EmailVerificationService {
  private http = inject(HttpClient);
  private base = '/api/email-verification';

  /**
   * ✅ CORREGIDO: El backend solo expone GET /verify/:token
   * No hay POST /verify, así que solo usamos GET
   */
  verifyToken(token: string): Observable<VerificationStatusResponse> {
    return this.http
      .get<VerificationStatusResponse>(`${this.base}/verify/${encodeURIComponent(token)}`, {
        withCredentials: true // ✅ CRÍTICO: Enviar cookies de sesión
      })
      .pipe(catchError((err) => throwError(() => this.normalizeError(err))));
  }

  /** Reenviar verificación (usuario logueado) */
  resendVerification(): Observable<ResendResponse> {
    return this.http
      .post<ResendResponse>(`${this.base}/resend`, {}, { withCredentials: true })
      .pipe(catchError((err) => throwError(() => this.normalizeError(err))));
  }

  /** Reenviar verificación (público, con email) */
  resendForUnverified(email: string): Observable<ResendResponse> {
    return this.http
      .post<ResendResponse>(`${this.base}/resend-unverified`, { email }, { withCredentials: true })
      .pipe(catchError((err) => throwError(() => this.normalizeError(err))));
  }

  /** Estado del correo de la cuenta autenticada. */
  status(email: string): Observable<VerificationStatusResponse> {
    return this.http
      .get<VerificationStatusResponse>(`${this.base}/status/${encodeURIComponent(email)}`, {
        withCredentials: true
      })
      .pipe(catchError((err) => throwError(() => this.normalizeError(err))));
  }

  // ==== Helpers de detección para la UI ====
  isEmailVerificationError(err: any): boolean {
    const code = err?.code || err?.error?.code || err?.error?.errors?.[0]?.code;
    const msg = (err?.message || err?.error?.message || '').toString().toLowerCase();
    if (code) return code === 'EMAIL_VERIFICATION_REQUIRED';
    return msg.includes('verify your email') || msg.includes('email verification required');
  }

  isCooldownError(err: any): boolean {
    const code = err?.code || err?.error?.code || err?.error?.errors?.[0]?.code;
    const msg = (err?.message || err?.error?.message || '').toString().toLowerCase();
    return code === 'COOLDOWN' || code === 'VERIFICATION_COOLDOWN_ACTIVE' ||
           msg.includes('cooldown') || msg.includes('2 minutos') || msg.includes('2 minutes');
  }

  isAlreadyVerifiedError(err: any): boolean {
    const code = err?.code || err?.error?.code || err?.error?.errors?.[0]?.code;
    const msg = (err?.message || err?.error?.message || '').toString().toLowerCase();
    return code === 'ALREADY_VERIFIED' || code === 'EMAIL_ALREADY_VERIFIED' ||
           msg.includes('already verified') || msg.includes('ya está verificado') ||
           msg.includes('ya verificado');
  }

  /**
   * Extrae el cooldown en segundos del error del backend
   * El backend ahora devuelve cooldownSeconds en los errores de cooldown
   */
  getCooldownSeconds(err: any): number {
    // Intenta extraer de múltiples ubicaciones posibles
    const cooldownSeconds = err?.error?.errors?.[0]?.cooldownSeconds ||
                          err?.error?.cooldownSeconds ||
                          err?.cooldownSeconds;

    // Si no hay cooldownSeconds, devuelve 120 (2 minutos) por defecto
    return cooldownSeconds || VERIFICATION_COOLDOWN_SECONDS;
  }

  private normalizeError(err: any) {
    return {
      status: err?.status,
      code: err?.error?.errors?.[0]?.code || err?.error?.code,
      message: err?.error?.message || err?.message || 'Error',
      cooldownSeconds: this.getCooldownSeconds(err)
    };
  }
}