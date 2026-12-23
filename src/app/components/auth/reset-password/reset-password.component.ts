import { Component, inject, signal, OnInit } from '@angular/core';
import { CommonModule, Location } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterModule } from '@angular/router';
import { PasswordResetService } from '../../../services/password-reset/password-reset.service';
import { firstValueFrom } from 'rxjs';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { HttpErrorResponse } from '@angular/common/http';
import { AuthService } from '../../../services/auth/auth';

@Component({
  standalone: true,
  selector: 'app-reset-password',
  imports: [CommonModule, FormsModule, RouterModule, TranslateModule],
  templateUrl: './reset-password.component.html',
  styleUrls: ['./reset-password.component.scss'],
})
export class ResetPasswordComponent implements OnInit {
  private route = inject(ActivatedRoute);
  private router = inject(Router);
  private location = inject(Location);
  private auth = inject(AuthService);
  private resetService = inject(PasswordResetService);
  private translate = inject(TranslateService);

  token = '';
  newPassword = '';
  confirmPassword = '';
  showPassword = false;
  showConfirmPassword = false;
  state = signal<'validating' | 'form' | 'success' | 'error'>('validating');
  error = signal<string>('');
  isLoading = signal(false);

  ngOnInit() {
    const fragment = this.route.snapshot.fragment ?? '';
    this.token = new URLSearchParams(fragment).get('token') ?? '';
    if (fragment) this.location.replaceState('/reset-password');
    if (/^[0-9a-f]{64}$/.test(this.token)) {
      void this.validateToken();
    } else {
      this.error.set(this.translate.instant('auth.resetPassword.errors.linkInvalid'));
      this.state.set('error');
    }
  }

  async validateToken() {
    try {
      const { data } = await firstValueFrom(this.resetService.validateToken(this.token));
      if (data.isValid) {
        this.state.set('form');
        return;
      }
      const key = data.status === 'expired' ? 'linkExpired' : 'linkInvalid';
      this.error.set(this.translate.instant(`auth.resetPassword.errors.${key}`));
    } catch {
      this.error.set(this.translate.instant('auth.resetPassword.errors.validationFailed'));
    }
    this.state.set('error');
  }

  togglePasswordVisibility(field: 'password' | 'confirm') {
    if (field === 'password') {
      this.showPassword = !this.showPassword;
    } else {
      this.showConfirmPassword = !this.showConfirmPassword;
    }
  }

  async resetPassword() {
    if (this.newPassword !== this.confirmPassword) {
      this.error.set(this.translate.instant('auth.resetPassword.errors.passwordsMismatch'));
      return;
    }

    // Validate password requirements (8 chars, uppercase, lowercase, number, special)
    if (this.newPassword.length < 8 || this.newPassword.length > 128) {
      this.error.set(this.translate.instant('auth.resetPassword.errors.minLengthError'));
      return;
    }

    if (!/[A-Z]/.test(this.newPassword)) {
      this.error.set(this.translate.instant('auth.resetPassword.errors.uppercaseError'));
      return;
    }

    if (!/[a-z]/.test(this.newPassword)) {
      this.error.set(this.translate.instant('auth.resetPassword.errors.lowercaseError'));
      return;
    }

    if (!/[0-9]/.test(this.newPassword)) {
      this.error.set(this.translate.instant('auth.resetPassword.errors.numberError'));
      return;
    }

    if (!/[!@#$%^&*()_+\-=\[\]{};':"\\|,.<>\/?]/.test(this.newPassword)) {
      this.error.set(this.translate.instant('auth.resetPassword.errors.specialError'));
      return;
    }

    this.isLoading.set(true);
    this.error.set('');

    try {
      await firstValueFrom(this.resetService.resetPassword(this.token, this.newPassword));
      this.token = '';
      this.newPassword = '';
      this.confirmPassword = '';
      this.auth.endSession(false);
      this.state.set('success');
    } catch (error) {
      const code = error instanceof HttpErrorResponse ? error.error?.code : undefined;
      if (code === 'TOKEN_EXPIRED' || code === 'TOKEN_INVALID') {
        this.error.set(this.translate.instant('auth.resetPassword.errors.requestNew'));
        this.state.set('error');
      } else {
        this.error.set(this.translate.instant('auth.resetPassword.errors.requestFailed'));
      }
    } finally {
      this.isLoading.set(false);
    }
  }

  goToLogin() {
    this.router.navigateByUrl('/');
  }

  goToForgotPassword() {
    this.router.navigateByUrl('/forgot-password');
  }
}
