import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { Role } from '../../models/user/user.model';
import { MemberHomeComponent } from './member-home';

describe('MemberHomeComponent', () => {
  let fixture: ComponentFixture<MemberHomeComponent>;
  const links = (selector: string): string[] =>
    Array.from(fixture.nativeElement.querySelectorAll(selector), (a: HTMLAnchorElement) => a.pathname);

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [MemberHomeComponent, TranslateModule.forRoot()],
      providers: [provideRouter([])],
    });
    const translate = TestBed.inject(TranslateService);
    translate.setTranslation('es', {
      home: { member: { greeting: '¡Hola, {{name}}!', complete: 'Completar mi perfil', credential: 'Mi credencial' } },
    });
    translate.use('es');
    fixture = TestBed.createComponent(MemberHomeComponent);
  });

  const scenarios: [Role[], string[]][] = [
    [[Role.USER, Role.CLIENT, Role.ADMIN], ['/venta', '/producto', '/cliente']],
    [[Role.DISTRIBUTOR, Role.USER], ['/venta', '/producto', '/cliente']],
    [[Role.PARTNER], ['/producto', '/decision', '/revisiones-mensuales']],
    [[Role.AUTHORITY], ['/venta', '/acuerdos-clandestinos', '/faqs']],
    [[Role.CLIENT], ['/tienda', '/mis-compras', '/faqs']],
    [[Role.USER], ['/tienda', '/mis-compras', '/faqs']],
    [[], ['/mis-compras', '/faqs', '/contactanos']],
  ];

  for (const [roles, expected] of scenarios) {
    it('shows the relevant shortcuts for ' + (roles.join(', ') || 'a member without roles'), () => {
      fixture.componentRef.setInput('member', { username: 'alex', roles });
      fixture.detectChanges();
      expect(links('.shortcut')).toEqual(expected);
      expect(links('.actions a')).toEqual(['/mi-cuenta', '/inbox']);
    });
  }

  it('updates the greeting and account action when the member completes their profile', () => {
    const member = { username: 'alex', roles: [Role.USER], hasPersonalInfo: false, person: null };
    fixture.componentRef.setInput('member', member);
    fixture.detectChanges();
    const page = fixture.nativeElement;
    expect(page.querySelector('h1').textContent).toBe('¡Hola, alex!');
    expect(page.querySelector('.actions a').textContent).toContain('Completar mi perfil');

    fixture.componentRef.setInput('member', {
      ...member, hasPersonalInfo: true, person: { name: '  Alexandra Rosa  ' },
    });
    fixture.detectChanges();
    expect(page.querySelector('h1').textContent).toBe('¡Hola, Alexandra!');
    expect(page.querySelector('.actions a').textContent).toContain('Mi credencial');
  });
});
