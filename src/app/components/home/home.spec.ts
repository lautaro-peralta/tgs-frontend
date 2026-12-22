import { TestBed } from '@angular/core/testing';
import { HttpClientTestingModule, HttpTestingController } from '@angular/common/http/testing';
import { ActivatedRoute, Router } from '@angular/router';
import { TranslateService } from '@ngx-translate/core';
import { HomeComponent } from './home';

describe('Home registration', () => {
  const credentials = {
    username: 'testuser',
    email: 'testuser@example.com',
    password: 'TemporaryPassword123!'
  };
  let component: HomeComponent;
  let http: HttpTestingController;

  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    TestBed.configureTestingModule({
      imports: [HomeComponent, HttpClientTestingModule],
      providers: [
        { provide: Router, useValue: jasmine.createSpyObj('Router', ['navigate']) },
        { provide: ActivatedRoute, useValue: { snapshot: { data: { authMode: 'register' } } } },
        { provide: TranslateService, useValue: { instant: (key: string) => key } }
      ]
    }).overrideComponent(HomeComponent, { set: { template: '', imports: [] } });
    http = TestBed.inject(HttpTestingController);
    component = TestBed.createComponent(HomeComponent).componentInstance;
    component.registerForm.setValue(credentials);
  });

  afterEach(() => {
    http.verify();
    localStorage.clear();
    sessionStorage.clear();
  });

  it('allows an immediate retry after failed delivery and keeps pending credentials out of storage', async () => {
    const registration = component.submitRegister();
    http.expectOne('/api/auth/register').flush({
      success: true, data: { verificationRequired: true, verificationEmailSent: false }
    });
    await registration;
    expect(component.waitingForVerification()).toBeTrue();
    expect(component.canResend()).toBeTrue();
    expect(component.errorRegister).toBeTruthy();
    expect(component.registerForm.controls.password.value).toBeFalsy();
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);

    const retry = component.resendVerificationEmailFromHome();
    const request = http.expectOne('/api/email-verification/resend-unverified');
    expect(request.request.body).toEqual({ email: credentials.email });
    request.flush({ success: true });
    await retry;
    expect(component.errorRegister).toBeNull();
    expect(component.canResend()).toBeFalse();
    expect(component.resendCooldown()).toBe(120);
    await component.resendVerificationEmailFromHome();
    http.expectNone('/api/email-verification/resend-unverified');

    component.returnToLogin();
    expect(component.waitingForVerification()).toBeFalse();
    expect(component.loginForm.controls.password.value).toBeFalsy();
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);
  });
});
