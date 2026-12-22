// src/app/pages/auth/register/register.component.ts
import { Component, inject, signal, OnDestroy, effect } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ReactiveFormsModule, FormBuilder, Validators, AbstractControl, ValidationErrors } from '@angular/forms';
import { RouterModule, Router } from '@angular/router';
import { TranslateModule } from '@ngx-translate/core';
import { Subject, takeUntil } from 'rxjs';
import { AuthService } from '../../../services/auth/auth';
import { EmailVerificationService, VerificationCooldown } from '../../../features/inbox/services/email.verification';
import { EmailVerificationSyncService } from '../../../services/email-verification-sync.service';

@Component({
  selector: 'app-register',
  standalone: true,
  imports: [CommonModule, ReactiveFormsModule, RouterModule, TranslateModule],
  templateUrl: './register.html',
  styleUrls: ['./register.scss']
})
export class RegisterComponent implements OnDestroy {
  private pendingLogin?: { email: string; password: string };
  private readonly fb = inject(FormBuilder);
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly emailVerificationService = inject(EmailVerificationService);
  private readonly syncService = inject(EmailVerificationSyncService);
  private readonly destroy$ = new Subject<void>();

  // Signals para el estado
  loading = signal(false);
  error = signal<string | null>(null);

  // Estado de verificación de email
  needsEmailVerification = signal(false);
  waitingForVerification = signal(false);
  registrationSuccess = signal(false);

  // Estado del botón de reenvío
  private readonly cooldown = new VerificationCooldown();
  readonly resendCooldown = this.cooldown.seconds;
  readonly canResend = this.cooldown.canResend;
  resendingEmail = signal(false);

  form = this.fb.group({
    username: ['', [
      Validators.required,
      Validators.minLength(3),
      Validators.maxLength(100)
    ]],
    email: ['', [
      Validators.required,
      Validators.email
    ]],
    password: ['', [
      Validators.required,
      Validators.minLength(8),
      this.passwordValidator
    ]],
  });

  constructor() {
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
   * Validador personalizado para la contraseña
   * Debe contener: mayúscula, minúscula, número y carácter especial
   */
  private passwordValidator(control: AbstractControl): ValidationErrors | null {
    const value = control.value;
    if (!value) return null;

    const hasUpperCase = /[A-Z]/.test(value);
    const hasLowerCase = /[a-z]/.test(value);
    const hasNumeric = /[0-9]/.test(value);
    const hasSpecialChar = /[@$!%*?&]/.test(value);

    const passwordValid = hasUpperCase && hasLowerCase && hasNumeric && hasSpecialChar;

    if (!passwordValid) {
      return {
        passwordStrength: {
          message: 'La contraseña debe contener al menos: una mayúscula, una minúscula, un número y un carácter especial (@$!%*?&)'
        }
      };
    }

    return null;
  }

  submit(): void {
    // Resetear estado de verificación antes de validar
    this.needsEmailVerification.set(false);
    this.waitingForVerification.set(false);
    this.registrationSuccess.set(false);

    // Validar formulario
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      this.showValidationErrors();
      return;
    }

    this.loading.set(true);
    this.error.set(null);

    const { username, email, password } = this.form.getRawValue();

    this.auth.register({
      username: username!,
      email: email!,
      password: password!
    }).pipe(
      takeUntil(this.destroy$)
    ).subscribe({
      next: (registration) => {
        this.loading.set(false);
        this.registrationSuccess.set(true);
        this.form.controls.password.reset();
        this.pendingLogin = { email: email!, password: password! };
        if (registration.verificationRequired === false) {
          this.handleEmailVerifiedFromAnotherTab(email!);
          return;
        }
        this.needsEmailVerification.set(true);
        this.waitingForVerification.set(true);
        if (registration.verificationEmailSent === false) {
          this.cooldown.clear();
          this.error.set('No se pudo enviar el correo. Usá el botón de reenvío.');
        } else {
          this.cooldown.start();
        }
      },
      error: (err) => {
        this.loading.set(false);
        this.error.set(err.message || 'No se pudo registrar');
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

          // Redirigir
          setTimeout(() => {
            this.router.navigateByUrl('/');
          }, 500);
        },
        error: (err) => {
          this.loading.set(false);
          this.waitingForVerification.set(false);
          this.error.set('Email verificado, pero ocurrió un error al iniciar sesión.');
        }
      });
  }

  /**
   * Muestra errores de validación específicos
   */
  private showValidationErrors(): void {
    const usernameControl = this.form.get('username');
    const emailControl = this.form.get('email');
    const passwordControl = this.form.get('password');

    if (usernameControl?.errors) {
      if (usernameControl.errors['required']) {
        this.error.set('El nombre de usuario es requerido');
      } else if (usernameControl.errors['minlength']) {
        this.error.set('El nombre de usuario debe tener al menos 3 caracteres');
      }
      return;
    }

    if (emailControl?.errors) {
      if (emailControl.errors['required']) {
        this.error.set('El email es requerido');
      } else if (emailControl.errors['email']) {
        this.error.set('El email no es válido');
      }
      return;
    }

    if (passwordControl?.errors) {
      if (passwordControl.errors['required']) {
        this.error.set('La contraseña es requerida');
      } else if (passwordControl.errors['minlength']) {
        this.error.set('La contraseña debe tener al menos 8 caracteres');
      } else if (passwordControl.errors['passwordStrength']) {
        this.error.set(passwordControl.errors['passwordStrength'].message);
      }
      return;
    }
  }

  /**
   * Obtiene el mensaje de error para un campo específico
   */
  getFieldError(fieldName: string): string | null {
    const control = this.form.get(fieldName);
    if (!control || !control.touched || !control.errors) {
      return null;
    }

    const errors = control.errors;
    if (errors['required']) return 'Este campo es requerido';
    if (errors['email']) return 'Email inválido';
    if (errors['minlength']) {
      return `Mínimo ${errors['minlength'].requiredLength} caracteres`;
    }
    if (errors['passwordStrength']) {
      return errors['passwordStrength'].message;
    }

    return 'Campo inválido';
  }

  /**
   * Limpia el mensaje de error
   */
  clearError(): void {
    this.error.set(null);
    this.needsEmailVerification.set(false);
    this.waitingForVerification.set(false);
  }

  /**
   * Reenvía el email de verificación
   */
  resendVerificationEmail(): void {
    const email = this.pendingLogin?.email;
    if (!email || this.resendingEmail() || !this.canResend()) return;
    this.resendingEmail.set(true);
    this.error.set(null);
    this.emailVerificationService.resendForUnverified(email)
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (response) => {
          this.resendingEmail.set(false);
          if (response.success) this.cooldown.start();
          else this.error.set('No se pudo solicitar el envío del correo.');
        },
        error: () => {
          this.resendingEmail.set(false);
          this.error.set('No se pudo solicitar el envío del correo.');
        }
      });
  }
}
