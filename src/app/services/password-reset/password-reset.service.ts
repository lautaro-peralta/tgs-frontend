import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';

type PasswordResetResponse = {
  success: boolean;
};

type TokenValidation = PasswordResetResponse & {
  data: { isValid: boolean; status: 'valid' | 'expired' | 'invalid' };
};

@Injectable({ providedIn: 'root' })
export class PasswordResetService {
  private http = inject(HttpClient);
  private base = '/api/password-reset';

  requestReset(email: string) {
    return this.http.post<PasswordResetResponse>(`${this.base}/request`, { email });
  }

  validateToken(token: string) {
    return this.http.post<TokenValidation>(`${this.base}/validate`, { token });
  }

  resetPassword(token: string, newPassword: string) {
    return this.http.post<PasswordResetResponse>(`${this.base}/reset`, { token, newPassword }, {
      withCredentials: true,
    });
  }
}
