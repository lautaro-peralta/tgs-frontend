import { TestBed } from '@angular/core/testing';
import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { of, throwError } from 'rxjs';
import { authInterceptor } from './auth.interceptor';
import { AuthService } from '../services/auth/auth';
import { NavigationStateService } from '../services/ui/navigation-state';

describe('authInterceptor', () => {
  let http: HttpClient;
  let backend: HttpTestingController;
  let auth: jasmine.SpyObj<AuthService>;

  beforeEach(() => {
    localStorage.removeItem('auth_user');
    auth = jasmine.createSpyObj<AuthService>('AuthService', [
      'isAuthenticated', 'refresh', 'notifySessionExpired', 'logout',
    ]);
    auth.isAuthenticated.and.returnValue(false);
    auth.refresh.and.returnValue(throwError(() => new Error('no refresh token')));
    auth.logout.and.returnValue(of(undefined));

    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([authInterceptor])),
        provideHttpClientTesting(),
        { provide: AuthService, useValue: auth },
        { provide: NavigationStateService, useValue: { hasNavigatedOnce: true } },
      ],
    });
    http = TestBed.inject(HttpClient);
    backend = TestBed.inject(HttpTestingController);
  });

  afterEach(() => localStorage.removeItem('auth_user'));

  function requestAnswered401(): jasmine.Spy {
    const onError = jasmine.createSpy('error');
    http.get('/api/users/me').subscribe({ error: onError });
    backend.expectOne('/api/users/me').flush(null, { status: 401, statusText: 'Unauthorized' });
    return onError;
  }

  it('leaves a visitor who never logged in where they are', () => {
    expect(requestAnswered401()).toHaveBeenCalled();
    expect(auth.notifySessionExpired).not.toHaveBeenCalled();
    expect(auth.logout).not.toHaveBeenCalled();
  });

  it('tells a logged-in user that the session ended', () => {
    auth.isAuthenticated.and.returnValue(true);
    expect(requestAnswered401()).toHaveBeenCalled();
    expect(auth.notifySessionExpired).toHaveBeenCalled();
    expect(auth.logout).toHaveBeenCalled();
  });

  it('tells a returning user whose stored session could not be restored', () => {
    localStorage.setItem('auth_user', '{}');
    requestAnswered401();
    expect(auth.notifySessionExpired).toHaveBeenCalled();
    expect(auth.logout).toHaveBeenCalled();
  });
});
