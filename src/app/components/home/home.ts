/** Portada, acceso, registro y verificación de correo. */
import { Component, computed, effect, inject, signal, OnDestroy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ReactiveFormsModule, FormBuilder, Validators } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { firstValueFrom, Subject, takeUntil } from 'rxjs';
import { EmailVerificationService } from '../../features/inbox/services/email.verification';
import { EmailVerificationSyncService } from '../../services/email-verification-sync.service';
import { AuthTransitionService } from '../../services/ui/auth-transition';
import { AuthService } from '../../services/auth/auth';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { logger } from '../../core/logger';
import { ActivatedRoute } from '@angular/router';

type IntroItem = { titleKey: string; detailKey: string };

@Component({
  standalone: true,
  selector: 'app-home',
  imports: [CommonModule, ReactiveFormsModule, TranslateModule, RouterLink],
  templateUrl: './home.html',
  styleUrls: ['./home.scss'],
})
export class HomeComponent implements OnDestroy {
  private pendingLogin?: { email: string; password: string };
  private fb = inject(FormBuilder);
  private auth = inject(AuthService);
  private router = inject(Router);
  private emailVerificationService = inject(EmailVerificationService);
  private syncService = inject(EmailVerificationSyncService);
  private transition = inject(AuthTransitionService);
  private translate = inject(TranslateService);
  private destroy$ = new Subject<void>();

  user = computed(() => this.auth.user());

  // --- Estado verificación email ---
  needsEmailVerification = signal(false);
  resendingEmail = signal(false);
  emailSent = signal(false);
  actualEmail = signal<string | null>(null); // Email real cuando se loguea con username
  waitingForVerification = signal(false);

  // Estado del botón de reenvío
  resendCooldown = signal(0); // Segundos restantes para poder reenviar
  canResend = signal(false); // Si puede reenviar el email

  private cooldownInterval?: any;

  // --- Auth panel / animaciones de entrada/salida ---
  showAuthPanel = true;
  entering = false;
  hiding = false;

  // --- Modo actual: login | register ---
  // Las rutas /login y /register montan este componente y piden el modo por
  // `data.authMode`, así que un enlace directo abre la pestaña correcta.
  private readonly route = inject(ActivatedRoute);
  mode = signal<'login' | 'register'>(
    this.route.snapshot.data['authMode'] === 'register' ? 'register' : 'login'
  );
  setMode(m: 'login' | 'register') {
    if (this.mode() === m) return;
    this.mode.set(m);
  }

  // --- Logo fallback ---
  logoOk = true;
  onLogoError() { this.logoOk = false; }

  // --- Formularios ---
  loginForm = this.fb.group({
    email: ['', [Validators.required, Validators.minLength(3)]], // Acepta email o username
    password: ['', [Validators.required]],
  });

  registerForm = this.fb.group({
    username: ['', [Validators.required, Validators.minLength(3)]],
    email: ['', [Validators.required, Validators.email]],
    password: ['', [
      Validators.required,
      Validators.minLength(8),
      Validators.pattern(/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[@$!%*?&])[A-Za-z\d@$!%*?&]+$/),
    ]],
  });

  loadingLogin = false;
  loadingRegister = false;
  errorLogin: string | null = null;
  errorRegister: string | null = null;

  // Mostrar/ocultar contraseña
  showLoginPwd = false;
  showRegisterPwd = false;

  // Mostrar requisitos de contraseña
  showRegisterPasswordRequirements = false;

  private welcomeTimer?: ReturnType<typeof setTimeout>;

  // ==========================
  // Intro cards (diseño original)
  // ==========================
  introItems: IntroItem[] = [
    { titleKey: 'home.intro.cards.1.title', detailKey: 'home.intro.cards.1.detail' },
    { titleKey: 'home.intro.cards.2.title', detailKey: 'home.intro.cards.2.detail' },
    { titleKey: 'home.intro.cards.3.title', detailKey: 'home.intro.cards.3.detail' },
    { titleKey: 'home.intro.cards.4.title', detailKey: 'home.intro.cards.4.detail' },
    { titleKey: 'home.intro.cards.5.title', detailKey: 'home.intro.cards.5.detail' },
    { titleKey: 'home.intro.cards.6.title', detailKey: 'home.intro.cards.6.detail' },
  ];

  // Set con índices de tarjetas "flipped"/expandibles
  flipped = new Set<number>();

  toggleFlip(i: number, ev?: Event) {
    ev?.preventDefault();
    ev?.stopPropagation();
    if (this.flipped.has(i)) this.flipped.delete(i);
    else this.flipped.add(i);
  }

  onCardKey(i: number, ev: KeyboardEvent) {
    // Soporta Enter y Space para accesibilidad
    if (ev.key === 'Enter' || ev.key === ' ') {
      ev.preventDefault();
      this.toggleFlip(i);
    }
  }
  // ==========================

  // --- Ocultar panel al loguearse con animación ---
  isLoggedIn = computed(() => !!this.user());
  private stopAuthEffect = effect(() => {
    const loggedIn = this.isLoggedIn();
    const mustShow = !loggedIn;
    if (mustShow && !this.showAuthPanel) {
      this.showAuthPanel = true;
      this.entering = true;
      queueMicrotask(() => setTimeout(() => (this.entering = false), 200));
    } else if (!mustShow && this.showAuthPanel) {
      // Durante la transición post-login (global), retenemos el panel
      if (this.transition.transitioning()) return;
      this.hiding = true;
      setTimeout(() => { this.showAuthPanel = false; this.hiding = false; }, 220);
    }
  });

  // --- Detectar verificación de email desde otra pestaña ---
  private verificationEffect = effect(() => {
    const verificationEvent = this.syncService.emailVerified();
    const waiting = this.waitingForVerification();

    logger.debug('[Home] 🔄 Effect ejecutado');
    logger.debug('[Home]   - Verification event:', verificationEvent);
    logger.debug('[Home]   - Waiting for verification:', waiting);

    if (verificationEvent) {
      logger.debug('[Home] ✅ Email verificado detectado!', verificationEvent);
      logger.debug('[Home]   - Email:', verificationEvent.email);
      logger.debug('[Home]   - Timestamp:', verificationEvent.timestamp);

      if (waiting) {
        logger.debug('[Home] 🚀 Procediendo con auto-login para:', verificationEvent.email);
        this.handleEmailVerifiedFromAnotherTab(verificationEvent.email);
      } else {
        logger.debug('[Home] ⏸️ No estamos esperando verificación (waiting=false), ignorando evento');
      }
    } else {
      logger.debug('[Home] ⏳ Aún no hay evento de verificación');
    }
  });

  // Handlers específicos para el password del registro (con requisitos)
  onRegisterPasswordFocus() {
    if (this.mode() !== 'register') return;
    this.showRegisterPasswordRequirements = true;
  }

  onRegisterPasswordBlur() {
    if (this.mode() !== 'register') return;
    // Solo ocultar las condiciones si el campo está vacío
    const passwordValue = this.registerForm.get('password')?.value || '';
    if (!passwordValue) {
      this.showRegisterPasswordRequirements = false;
    }
  }

  // Métodos para validar requisitos de contraseña
  passwordHasMinLength(): boolean {
    const password = this.registerForm.get('password')?.value || '';
    return password.length >= 8;
  }

  passwordHasUppercase(): boolean {
    const password = this.registerForm.get('password')?.value || '';
    return /[A-Z]/.test(password);
  }

  passwordHasLowercase(): boolean {
    const password = this.registerForm.get('password')?.value || '';
    return /[a-z]/.test(password);
  }

  passwordHasNumber(): boolean {
    const password = this.registerForm.get('password')?.value || '';
    return /\d/.test(password);
  }

  passwordHasSpecial(): boolean {
    const password = this.registerForm.get('password')?.value || '';
    return /[@$!%*?&]/.test(password);
  }
  // ==========================

  ngOnDestroy() {
    this.pendingLogin = undefined;
    if (this.welcomeTimer !== undefined) {
      clearTimeout(this.welcomeTimer);
      if (this.transition.mode() === 'login') this.transition.finish();
    }
    clearInterval(this.cooldownInterval);
    this.destroy$.next();
    this.destroy$.complete();
    this.syncService.reset();
  }

  async submitLogin() {
    if (this.loginForm.invalid) {
      this.loginForm.markAllAsTouched();

      // Validación específica de campos
      const emailControl = this.loginForm.get('email');
      const passwordControl = this.loginForm.get('password');

      if (!emailControl?.value || !passwordControl?.value) {
        this.errorLogin = this.translate.instant('auth.errors.complete_fields');
      } else if (emailControl.hasError('required') || emailControl.hasError('minLength')) {
        this.errorLogin = this.translate.instant('auth.errors.email_or_username_invalid');
      } else if (passwordControl.hasError('required')) {
        this.errorLogin = this.translate.instant('auth.errors.complete_fields');
      } else {
        this.errorLogin = this.translate.instant('auth.errors.complete_fields');
      }
      return;
    }

    this.errorLogin = null;
    this.needsEmailVerification.set(false);
    this.emailSent.set(false);
    this.actualEmail.set(null);
    this.loadingLogin = true;

    // Extract email and password before try block so they're accessible in catch
    const { email, password } = this.loginForm.getRawValue()!;

    try {
      await firstValueFrom(this.auth.login({ email: email!, password: password! }));

      this.showWelcome();
    } catch (error: any) {
      // ✅ Detectar error de verificación
      if (this.emailVerificationService.isEmailVerificationError(error)) {
        logger.debug('[Home] 🔍 Error completo recibido:', error);
        logger.debug('[Home] 🔍 error.error:', error?.error);
        logger.debug('[Home] 🔍 error.error.email:', error?.error?.email);
        logger.debug('[Home] 🔍 error.email (nivel superior):', error?.email);

        this.needsEmailVerification.set(true);
        this.emailSent.set(false);
        this.waitingForVerification.set(true);
        this.errorLogin = null;

        // ✅ Extraer el email real de la respuesta (CRÍTICO cuando se loguea con username)
        // Primero intentar nivel superior (error normalizado), luego error.error (directo del backend)
        let emailToVerify = email!;
        const realEmail = (error as any)?.email || error?.error?.email;

        if (realEmail) {
          logger.debug('[Home] ✅ Email real extraído del backend:', realEmail);
          this.actualEmail.set(realEmail);
          emailToVerify = realEmail;
        } else {
          logger.warn('[Home] ⚠️ Backend NO devolvió el email real. Usando valor ingresado:', emailToVerify);
        }

        logger.debug('[Home] Guardando credenciales para auto-login con email:', emailToVerify);
        this.pendingLogin = {
          email: emailToVerify,
          password: password!
        };



        // ✅ Iniciar temporizador SIEMPRE al activar waitingForVerification
        this.startResendCooldown();

        // ✅ Enviar automáticamente el email de verificación (como en el registro)
        logger.debug('[Home] 📧 Intentando enviar automáticamente email de verificación para:', emailToVerify);
        this.emailVerificationService.resendForUnverified(emailToVerify)
          .subscribe({
            next: (response) => {
              logger.debug('[Home] Respuesta del servidor:', response);
              if (response.success) {
                this.emailSent.set(true);
                logger.debug('[Home] ✅ Email de verificación enviado automáticamente con éxito');
                this.errorLogin = null;
              } else {
                logger.warn('[Home] ⚠️ El servidor respondió pero no fue exitoso:', response.message);
              }
            },
            error: (err: any) => {
              logger.error('[Home] ❌ Error completo al enviar email:', err);
              logger.error('[Home] Error status:', err.status);
              logger.error('[Home] Error message:', err.message);
              logger.error('[Home] Error body:', err.error);

              // No mostrar error si ya está verificado o está en cooldown
              if (this.emailVerificationService.isAlreadyVerifiedError(err)) {
                logger.debug('[Home] Email ya verificado');
                this.errorLogin = this.translate.instant('auth.errors.email_already_verified');
              } else if (this.emailVerificationService.isCooldownError(err)) {
                logger.debug('[Home] Email enviado recientemente, en cooldown');
                this.emailSent.set(true); // Marcar como enviado para no confundir al usuario
                this.errorLogin = null;
              } else {
                logger.error('[Home] Error inesperado al enviar email automáticamente');
                this.errorLogin = this.translate.instant('auth.errors.email_send_failed_use_button');
              }
            }
          });

      } else {
        this.pendingLogin = undefined;

        // Detectar y traducir errores comunes del backend
        const errorMessage = error?.message || error?.error?.message || '';

        if (errorMessage.toLowerCase().includes('invalid credentials') ||
            errorMessage.toLowerCase().includes('credenciales inválidas')) {
          this.errorLogin = this.translate.instant('auth.errors.login_failed');
        } else if (errorMessage.toLowerCase().includes('user not found') ||
                   errorMessage.toLowerCase().includes('usuario no encontrado')) {
          this.errorLogin = this.translate.instant('auth.errors.user_not_found');
        } else if (error?.status === 401 || error?.status === 403) {
          this.errorLogin = this.translate.instant('auth.errors.login_failed');
        } else {
          this.errorLogin = errorMessage || this.translate.instant('auth.errors.login_failed');
        }
      }
    } finally {
      this.loadingLogin = false;
    }
  }

  async resendVerificationEmailFromHome() {
    logger.debug('[Home] 🔄 Botón de reenvío clickeado');

    // Intentar obtener el email de múltiples fuentes
    let emailToUse = this.actualEmail(); // Primero el email real (cuando se loguea con username)

    emailToUse ||= this.pendingLogin?.email ?? null;

    if (!emailToUse) {
      // Fallback a los formularios
      const isLogin = this.mode() === 'login';
      emailToUse = (isLogin
        ? this.loginForm.get('email')?.value
        : this.registerForm.get('email')?.value) || null;
      logger.debug('[Home] Email obtenido del formulario:', emailToUse, 'Modo:', this.mode());
    }

    if (!emailToUse) {
      logger.error('[Home] ❌ No se pudo obtener el email para reenviar');
      this.errorLogin = this.translate.instant('auth.errors.enter_email');
      this.errorRegister = this.translate.instant('auth.errors.enter_email');
      return;
    }

    logger.debug('[Home] 📧 Reenviando email a:', emailToUse);
    this.resendingEmail.set(true);
    this.errorLogin = null;
    this.errorRegister = null;
    this.emailSent.set(false);

    try {
      const response = await firstValueFrom(
        this.emailVerificationService.resendForUnverified(emailToUse)
      );

      logger.debug('[Home] Respuesta del reenvío:', response);
      if (response.success) {
        this.emailSent.set(true);
        this.errorLogin = null;
        this.errorRegister = null;
        logger.debug('[Home] ✅ Email reenviado exitosamente');
        // Reiniciar temporizador de cooldown
        this.startResendCooldown();
      } else {
        logger.warn('[Home] ⚠️ Reenvío no exitoso:', response.message);
        this.errorLogin = response.message || this.translate.instant('auth.errors.email_send_failed');
        this.errorRegister = response.message || this.translate.instant('auth.errors.email_send_failed');
      }
    } catch (err: any) {
      logger.error('[Home] ❌ Error al reenviar:', err);

      if (this.emailVerificationService.isCooldownError(err)) {
        const cooldownMsg = this.translate.instant('auth.errors.cooldown');
        this.errorLogin = cooldownMsg;
        this.errorRegister = cooldownMsg;
      } else if (this.emailVerificationService.isAlreadyVerifiedError(err)) {
        const verifiedMsg = this.translate.instant('auth.errors.already_verified');
        this.errorLogin = verifiedMsg;
        this.errorRegister = verifiedMsg;
        this.needsEmailVerification.set(false);
        this.actualEmail.set(null);
      } else if (err.status === 404) {
        const notFoundMsg = this.translate.instant('auth.errors.user_not_found');
        this.errorLogin = notFoundMsg;
        this.errorRegister = notFoundMsg;
      } else {
        const genericMsg = err.message || this.translate.instant('auth.errors.verification_send_failed');
        this.errorLogin = genericMsg;
        this.errorRegister = genericMsg;
      }
    } finally {
      this.resendingEmail.set(false);
      logger.debug('[Home] Reenvío completado. resendingEmail.set(false)');
    }
  }

  /**
   * Maneja cuando el email fue verificado desde otra pestaña (auto-login)
   */
  private handleEmailVerifiedFromAnotherTab(email: string): void {
    const pending = this.pendingLogin;
    if (!pending || pending.email.trim().toLowerCase() !== email.trim().toLowerCase()) {
      return;
    }

    this.pendingLogin = undefined;
    const { email: savedEmail, password } = pending;
    this.loadingLogin = true;
    this.loadingRegister = true;
    this.auth.login({ email: savedEmail, password })
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: () => {
          this.waitingForVerification.set(false);
          this.needsEmailVerification.set(false);
          this.loadingLogin = false;
          this.loadingRegister = false;
          this.showWelcome();
        },
        error: (err) => {
          logger.error('[Home] ❌ Error en auto-login:', err);
          logger.error('[Home]   - Status:', err?.status);
          logger.error('[Home]   - Message:', err?.message);
          logger.error('[Home]   - Error body:', err?.error);

          this.loadingLogin = false;
          this.loadingRegister = false;
          this.waitingForVerification.set(false);
          this.errorLogin = this.translate.instant('auth.errors.auto_login_failed');
          this.errorRegister = this.translate.instant('auth.errors.auto_login_failed');
        }
      });
  }

  private showWelcome(): void {
    this.pendingLogin = undefined;
    this.loginForm.controls.password.reset();
    this.registerForm.controls.password.reset();
    this.showAuthPanel = false;
    this.hiding = false;
    this.transition.start('login');
    this.transition.setSuccess();
    clearTimeout(this.welcomeTimer);
    this.welcomeTimer = setTimeout(() => {
      this.welcomeTimer = undefined;
      this.transition.finish();
    }, 700);
  }

  returnToLogin(): void {
    this.loginForm.patchValue({ email: this.pendingLogin?.email ?? this.loginForm.controls.email.value });
    this.pendingLogin = undefined;
    this.waitingForVerification.set(false);
    this.needsEmailVerification.set(false);
    this.setMode('login');
  }

  async submitRegister() {
    this.pendingLogin = undefined;
    // Resetear estado de verificación ANTES de validar
    this.needsEmailVerification.set(false);
    this.emailSent.set(false);
    this.waitingForVerification.set(false);

    if (this.registerForm.invalid) {
      this.registerForm.markAllAsTouched();

      // Validación específica de campos
      const usernameControl = this.registerForm.get('username');
      const emailControl = this.registerForm.get('email');
      const passwordControl = this.registerForm.get('password');

      if (!usernameControl?.value || !emailControl?.value || !passwordControl?.value) {
        this.errorRegister = this.translate.instant('auth.errors.complete_fields');
      } else if (usernameControl.hasError('required') || usernameControl.hasError('minLength')) {
        this.errorRegister = this.translate.instant('auth.errors.complete_fields');
      } else if (emailControl.hasError('email')) {
        this.errorRegister = this.translate.instant('auth.errors.email_invalid');
      } else if (passwordControl.hasError('minLength')) {
        this.errorRegister = this.translate.instant('auth.errors.password_min_length');
      } else if (passwordControl.hasError('pattern')) {
        this.errorRegister = this.translate.instant('auth.errors.password_requirements');
      } else {
        this.errorRegister = this.translate.instant('auth.errors.complete_fields');
      }
      return;
    }

    this.errorRegister = null;
    this.loadingRegister = true;

    try {
      const { username, email, password } = this.registerForm.getRawValue()!;

      const reg = await firstValueFrom(
        this.auth.register({ username: username!, email: email!, password: password! })
      );

      if (reg.verificationRequired === false) {
        this.loginForm.patchValue({ email, password });
        this.setMode('login');
        await this.submitLogin();
        return;
      }

      this.pendingLogin = { email: email!, password: password! };

      // ✅ Siempre mostrar banner de verificación después del registro
      this.needsEmailVerification.set(true);
      this.emailSent.set(true);
      this.waitingForVerification.set(true);
      this.errorRegister = null;

      // ✅ Mensaje informativo
      logger.debug('[Home] Esperando verificación de email para:', email);


      // Iniciar temporizador de 30 segundos para reenvío
      this.startResendCooldown();

    } catch (e: any) {
      logger.error('[Home] Register error:', e);

      // ✅ Si falla el registro, limpiar pendingAuth
      this.pendingLogin = undefined;

      if (this.emailVerificationService.isEmailVerificationError(e)) {
        this.needsEmailVerification.set(true);
        this.emailSent.set(true);
        this.errorRegister = null;
      } else {
        // Detectar y traducir errores comunes del backend
        const errorMessage = e?.message || e?.error?.message || '';

        if (errorMessage.toLowerCase().includes('email already exists') ||
            errorMessage.toLowerCase().includes('email ya existe')) {
          this.errorRegister = this.translate.instant('auth.errors.email_already_exists');
        } else if (errorMessage.toLowerCase().includes('username already exists') ||
                   errorMessage.toLowerCase().includes('usuario ya existe')) {
          this.errorRegister = this.translate.instant('auth.errors.username_already_exists');
        } else if (e?.status === 409) {
          this.errorRegister = this.translate.instant('auth.errors.account_already_exists');
        } else {
          this.errorRegister = errorMessage || this.translate.instant('auth.errors.register_failed');
        }
      }
    } finally {
      this.loadingRegister = false;
    }
  }

  scrollToIntro(): void {
    if (typeof window === 'undefined') return;
    const el = document.getElementById('intro-panel');
    el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  goStore() { this.router.navigateByUrl('/tienda'); }

  /**
   * Inicia el temporizador de 30 segundos para poder reenviar el email
   */
  private startResendCooldown(): void {
    this.resendCooldown.set(30);
    this.canResend.set(false);

    // Limpiar intervalo anterior si existe
    if (this.cooldownInterval) {
      clearInterval(this.cooldownInterval);
    }

    // Iniciar cuenta regresiva
    this.cooldownInterval = setInterval(() => {
      const current = this.resendCooldown();
      if (current > 0) {
        this.resendCooldown.set(current - 1);
      } else {
        // Cuando llega a 0, habilitar el botón de reenvío
        this.canResend.set(true);
        if (this.cooldownInterval) {
          clearInterval(this.cooldownInterval);
          this.cooldownInterval = undefined;
        }
      }
    }, 1000);
  }
}
