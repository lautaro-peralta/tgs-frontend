/** Portada, acceso, registro y verificación de correo. */
import { Component, computed, effect, ElementRef, inject, signal, OnDestroy, viewChild } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ReactiveFormsModule, FormBuilder, Validators } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { firstValueFrom, Subject, takeUntil } from 'rxjs';
import { EmailVerificationService, VerificationCooldown } from '../../features/inbox/services/email.verification';
import { EmailVerificationSyncService } from '../../services/email-verification-sync.service';
import { AuthTransitionService } from '../../services/ui/auth-transition';
import { AuthService } from '../../services/auth/auth';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { MemberHomeComponent } from './member-home';
import { AuthExamples } from './auth-examples';
import { ActivatedRoute } from '@angular/router';

@Component({
  standalone: true,
  selector: 'app-home',
  imports: [CommonModule, ReactiveFormsModule, TranslateModule, RouterLink, AuthExamples, MemberHomeComponent],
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
  waitingForVerification = signal(false);

  // Estado del botón de reenvío
  private readonly cooldown = new VerificationCooldown();
  readonly resendCooldown = this.cooldown.seconds;
  readonly canResend = this.cooldown.canResend;

  // --- Auth panel / animaciones de entrada/salida ---
  showAuthPanel = !this.user();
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
    this.cancelVerification();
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

  readonly introItems = [
    { icon: 'inventory_2', titleKey: 'home.intro.cards.1.title', detailKey: 'home.intro.cards.1.detail' },
    { icon: 'shopping_cart', titleKey: 'home.intro.cards.2.title', detailKey: 'home.intro.cards.2.detail' },
    { icon: 'local_shipping', titleKey: 'home.intro.cards.3.title', detailKey: 'home.intro.cards.3.detail' },
    { icon: 'monitoring', titleKey: 'home.intro.cards.4.title', detailKey: 'home.intro.cards.4.detail' },
    { icon: 'manage_accounts', titleKey: 'home.intro.cards.5.title', detailKey: 'home.intro.cards.5.detail' },
    { icon: 'code', titleKey: 'home.intro.cards.6.title', detailKey: 'home.intro.cards.6.detail' },
  ].map(item => ({ ...item, expanded: false }));

  // Esperamos a que se vea la mayor parte de la primera tarjeta antes de animar.
  private readonly introGrid = viewChild<ElementRef<HTMLElement>>('introGrid');
  private readonly introEntrance = effect(onCleanup => {
    const grid = this.introGrid()?.nativeElement;
    if (!grid || typeof IntersectionObserver === 'undefined') return;

    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      grid.classList.add('in-view');
      observer.disconnect();
    }, { rootMargin: '0px 0px -48px 0px' });
    observer.observe(grid);
    onCleanup(() => observer.disconnect());
  });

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
    if (verificationEvent && this.waitingForVerification()) {
      this.handleEmailVerifiedFromAnotherTab(verificationEvent.email);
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
    this.cancelVerification();
    if (this.welcomeTimer !== undefined) {
      clearTimeout(this.welcomeTimer);
      if (this.transition.mode() === 'login') this.transition.finish();
    }
    this.destroy$.next();
    this.destroy$.complete();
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
    this.loadingLogin = true;

    // Extract email and password before try block so they're accessible in catch
    const { email, password } = this.loginForm.getRawValue()!;

    try {
      await firstValueFrom(this.auth.login({ email: email!, password: password! }));

      this.showWelcome();
    } catch (error: any) {
      if (this.emailVerificationService.isEmailVerificationError(error)) {
        this.pendingLogin = {
          email: error?.email || error?.error?.email || email!,
          password: password!
        };
        this.loginForm.controls.password.reset();
        this.needsEmailVerification.set(true);
        this.waitingForVerification.set(true);
        await this.resendVerificationEmailFromHome();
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
    const pending = this.pendingLogin;
    if (!pending || this.resendingEmail() || !this.canResend()) return;

    this.resendingEmail.set(true);
    this.errorLogin = null;
    this.errorRegister = null;
    this.emailSent.set(false);
    try {
      const response = await firstValueFrom(
        this.emailVerificationService.resendForUnverified(pending.email).pipe(takeUntil(this.destroy$))
      );
      if (this.pendingLogin !== pending) return;
      // El endpoint público confirma la solicitud, sin revelar el estado de la cuenta.
      if (response.success) {
        this.emailSent.set(true);
        this.cooldown.start();
      } else {
        this.showResendError();
      }
    } catch {
      if (this.pendingLogin === pending) this.showResendError();
    } finally {
      if (this.pendingLogin === pending) this.resendingEmail.set(false);
    }
  }

  private showResendError(): void {
    const message = this.translate.instant('auth.errors.email_send_failed_use_button');
    if (this.mode() === 'login') this.errorLogin = message;
    else this.errorRegister = message;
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
        error: () => {
          this.cancelVerification();
          this.loadingLogin = false;
          this.loadingRegister = false;
          this.waitingForVerification.set(false);
          this.errorLogin = this.translate.instant('auth.errors.auto_login_failed');
          this.errorRegister = this.translate.instant('auth.errors.auto_login_failed');
        }
      });
  }

  private cancelVerification(): void {
    this.pendingLogin = undefined;
    this.waitingForVerification.set(false);
    this.needsEmailVerification.set(false);
    this.resendingEmail.set(false);
    this.emailSent.set(false);
    this.cooldown.clear();
    this.syncService.reset();
  }

  private showWelcome(): void {
    this.cancelVerification();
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
    this.cancelVerification();
    this.errorLogin = null;
    this.errorRegister = null;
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

      this.registerForm.controls.password.reset();
      if (reg.verificationRequired === false) {
        this.loginForm.patchValue({ email, password });
        this.setMode('login');
        await this.submitLogin();
        return;
      }

      this.pendingLogin = { email: email!, password: password! };

      this.needsEmailVerification.set(true);
      this.waitingForVerification.set(true);
      if (reg.verificationEmailSent === false) {
        this.cooldown.clear();
        this.showResendError();
      } else {
        this.emailSent.set(true);
        this.cooldown.start();
      }
    } catch (e: any) {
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

}
