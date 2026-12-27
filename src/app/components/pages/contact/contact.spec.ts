import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { TranslateModule } from '@ngx-translate/core';
import { ContactComponent } from './contact';

describe('ContactComponent', () => {
  it('keeps the location, hours, direct contact channels and project resources together', () => {
    TestBed.configureTestingModule({
      imports: [ContactComponent, TranslateModule.forRoot()],
      providers: [provideRouter([])],
    });
    const fixture = TestBed.createComponent(ContactComponent);
    fixture.detectChanges();
    const page: HTMLElement = fixture.nativeElement;
    expect(page.querySelector('address')?.textContent).toContain('contact.location.address');
    expect(page.querySelector('dl')?.textContent).toContain('contact.hours.support.value');
    expect(page.querySelector('dl')?.textContent).toContain('contact.hours.commercial.value');

    const links = Array.from(page.querySelectorAll('a'), a => a.href);
    for (const prefix of ['tel:', 'mailto:', 'https://wa.me/', 'https://maps.app.goo.gl/',
      'https://github.com/', 'https://www.frro.utn.edu.ar/']) {
      expect(links.some(href => href.startsWith(prefix))).withContext(prefix).toBeTrue();
    }
    expect(page.querySelector('.resources a[href^="mailto:"]')).toBeTruthy();
  });
});
