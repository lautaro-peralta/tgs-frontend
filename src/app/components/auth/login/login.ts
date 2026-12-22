// src/app/pages/login/login.component.ts
import { Component, inject, signal, OnDestroy, effect } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router, RouterModule, ActivatedRoute } from '@angular/router';
import { HttpErrorResponse } from '@angular/common/http';
import { Subject, takeUntil } from 'rxjs';
import { AuthService } from '../../../services/auth/auth.js';
import { EmailVerificationService, VerificationCooldown } from '../../../features/inbox/services/email.verification.js';
import { EmailVerificationSyncService } from '../../../services/email-verification-sync.service.js';
import { TranslateModule } from '@ngx-translate/core';

@Component({
  selector: 'app-login',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterModule, TranslateModule],
  templateUrl: './login.html',
  styleUrls: ['./login.scss']
})
export class LoginComponent implements OnDestroy {
  private pendingLogin?: { email: string; password: string };
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly emailVerificationService = inject(EmailVerificationService);
  private readonly syncService = inject(EmailVerificationSyncService);
  private readonly destroy$ = new Subject<void>();

  // Estado del formulario
  email = signal('');
  password = signal('');
  loading = signal(false);
  error = signal<string | null>(null);

  // Estado de verificación de email
  needsEmailVerification = signal(false);
  resendingEmail = signal(false);
  emailSent = signal(false);
  actualEmail = signal<string | null>(null); // Email real del usuario (cuando se loguea con username)

  // Estado de espera de verificación
  waitingForVerification = signal(false);

  // Mensaje de éxito (ej: después de registro)
  successMessage = signal<string | null>(null);

  // Estado del botón de reenvío
  private readonly cooldown = new VerificationCooldown();
  readonly resendCooldown = this.cooldown.seconds;
  readonly canResend = this.cooldown.canResend;

  constructor() {
    // Verificar si hay mensajes de éxito en query params
    this.route.queryParams
      .pipe(takeUntil(this.destroy$))
      .subscribe(params => {
        if (params['message']) {
          this.successMessage.set(params['message']);
          // Limpiar después de 5 segundos
          setTimeout(() => this.successMessage.set(null), 5000);
        }
        if (params['verified'] === 'true') {
          this.successMessage.set('¡Email verificado correctamente! Ahora puedes iniciar sesión.');
          setTimeout(() => this.successMessage.set(null), 5000);
        }
      });

    // Effect para detectar cuando el email fue verificado desde otra pestaña
    effect(() => {
      const verificationEvent = this.syncService.emailVerified();
      if (verificationEvent && this.waitingForVerification()) {
        this.handleEmailVerifiedFromAnotherTab(verificationEvent.email);
      }
    });

  }

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();

    // Limpiar el temporizador de cooldown
    this.pendingLogin = undefined;
    this.cooldown.clear();

    // Limpiar el servicio de sincronización
    this.syncService.reset();
  }

  /**
   * Maneja el envío del formulario de login
   */
  onSubmit(): void {
    // Limpiar estados previos
    this.error.set(null);
    this.needsEmailVerification.set(false);
    this.emailSent.set(false);

    // Validar campos
    if (!this.email() || !this.password()) {
      this.error.set('Por favor completa todos los campos');
      return;
    }

    // No validar formato específico - acepta email o username
    if (this.email().trim().length < 3) {
      this.error.set('El email o usuario debe tener al menos 3 caracteres');
      return;
    }

    this.loading.set(true);

    this.auth.login({
      email: this.email(),
      password: this.password()
    }).pipe(
      takeUntil(this.destroy$)
    ).subscribe({
      next: () => {
        this.loading.set(false);
        
        // Redirigir al home o a la ruta anterior
        const returnUrl = this.route.snapshot.queryParams['returnUrl'] || '/';
        this.router.navigateByUrl(returnUrl);
      },
      error: (err: HttpErrorResponse) => {
        this.loading.set(false);
        this.handleLoginError(err);
      }
    });
  }

  /**
   * Maneja errores de login con caso especial para verificación de email
   */
  private handleLoginError(error: HttpErrorResponse): void {

    // ✅ Detectar error de email no verificado usando el servicio
    if (this.emailVerificationService.isEmailVerificationError(error)) {
      this.needsEmailVerification.set(true);
      this.error.set('Debes verificar tu email antes de iniciar sesión.');

      // Extraer el email real de la respuesta (útil cuando se loguea con username)
      // Primero intentar nivel superior (error normalizado), luego error.error (directo del backend)
      let emailToVerify = this.email();
      const realEmail = (error as any)?.email || error.error?.email;

      if (realEmail) {
        this.actualEmail.set(realEmail);
        emailToVerify = realEmail;
      }

      // Guardar credenciales para auto-login después de verificación
      this.pendingLogin = {
        email: emailToVerify,
        password: this.password()
      };

      this.password.set('');
      this.waitingForVerification.set(true);
      this.resendVerificationEmail();
      return;
    }

    // Otros errores comunes
    if (error.status === 401) {
      this.error.set('Email o contraseña incorrectos');
    } else if (error.status === 404) {
      this.error.set('No existe una cuenta con este email');
    } else if (error.status === 429) {
      this.error.set('Demasiados intentos de login. Por favor espera unos minutos.');
    } else if (error.error?.message) {
      this.error.set(error.error.message);
    } else if (error.status === 0) {
      this.error.set('No se pudo conectar con el servidor. Verifica tu conexión.');
    } else {
      this.error.set('Error al iniciar sesión. Intenta nuevamente.');
    }
  }

  /**
   * Reenvía el email de verificación para usuario no verificado
   */
  resendVerificationEmail(): void {
    const email = this.pendingLogin?.email;
    if (!email || this.resendingEmail() || !this.canResend()) return;
    this.resendingEmail.set(true);
    this.error.set(null);
    this.emailSent.set(false);
    this.emailVerificationService.resendForUnverified(email)
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (response) => {
          this.resendingEmail.set(false);
          if (response.success) {
            this.emailSent.set(true);
            this.cooldown.start();
          } else {
            this.error.set('No se pudo solicitar el envío del correo.');
          }
        },
        error: () => {
          this.resendingEmail.set(false);
          this.error.set('No se pudo solicitar el envío del correo.');
        }
      });
  }

  /**
   * Maneja cuando el email fue verificado desde otra pestaña
   */
  private handleEmailVerifiedFromAnotherTab(email: string): void {
    const pending = this.pendingLogin;
    if (!pending || pending.email.trim().toLowerCase() !== email.trim().toLowerCase()) {
      return;
    }

    this.pendingLogin = undefined;
    const { email: savedEmail, password } = pending;
    this.loading.set(true);
    this.auth.login({ email: savedEmail, password })
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: () => {
          this.loading.set(false);
          this.waitingForVerification.set(false);

          // Mostrar animación de éxito
          this.successMessage.set('¡Email verificado! Iniciando sesión...');

          // Redirigir
          const returnUrl = this.route.snapshot.queryParams['returnUrl'] || '/';
          setTimeout(() => {
            this.router.navigateByUrl(returnUrl);
          }, 1000);
        },
        error: (err) => {
          this.loading.set(false);
          this.waitingForVerification.set(false);
          this.error.set('Email verificado, pero ocurrió un error al iniciar sesión. Por favor intenta nuevamente.');
        }
      });
  }

  /**
   * Limpia los mensajes de error y estados
   */
  clearError(): void {
    this.error.set(null);
    this.needsEmailVerification.set(false);
    this.emailSent.set(false);
    this.actualEmail.set(null);
    this.pendingLogin = undefined;
    this.waitingForVerification.set(false);
    this.cooldown.clear();
  }

  /**
   * Limpia el mensaje de éxito
   */
  clearSuccess(): void {
    this.successMessage.set(null);
  }

}
