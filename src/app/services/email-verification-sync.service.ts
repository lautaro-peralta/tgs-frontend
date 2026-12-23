import { Injectable, OnDestroy, signal } from '@angular/core';

interface VerificationEvent {
  email: string;
  timestamp: number;
}

@Injectable({ providedIn: 'root' })
export class EmailVerificationSyncService implements OnDestroy {
  private readonly channel = typeof BroadcastChannel === 'undefined'
    ? null
    : new BroadcastChannel('email-verification-channel');

  readonly emailVerified = signal<VerificationEvent | null>(null);

  constructor() {
    if (this.channel) {
      this.channel.onmessage = ({ data }) => {
        if (typeof data?.email === 'string' && typeof data.timestamp === 'number') {
          this.emailVerified.set(data);
        }
      };
    }
  }

  notifyEmailVerified(email: string): void {
    this.channel?.postMessage({ email, timestamp: Date.now() });
  }

  reset(): void {
    this.emailVerified.set(null);
  }

  ngOnDestroy(): void {
    this.channel?.close();
  }
}
