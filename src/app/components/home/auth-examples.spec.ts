import { Component } from '@angular/core';
import { fakeAsync, TestBed, tick } from '@angular/core/testing';
import { AuthExamples } from './auth-examples';

@Component({
  imports: [AuthExamples],
  template: `
    <form [authExamples]="mode" #example="authExamples">
      <input [placeholder]="example.text().username" />
      <input [placeholder]="example.text().email" />
      <input type="password" [placeholder]="example.text().password" />
    </form>
  `,
})
class ExampleForm {
  mode: 'login' | 'register' = 'register';
}

describe('Auth examples', () => {
  function render(reduced = false) {
    const media = Object.assign(new EventTarget(), { matches: reduced });
    spyOn(window, 'matchMedia').and.returnValue(media as MediaQueryList);
    spyOnProperty(document, 'hidden').and.returnValue(false);
    const fixture = TestBed.createComponent(ExampleForm);
    fixture.detectChanges();
    const fields = Array.from<HTMLInputElement>(fixture.nativeElement.querySelectorAll('input'));
    const examples = () => fields.map(field => field.placeholder);
    return { media, fixture, fields, examples };
  }

  it('types registration examples in order without filling or submitting any values', fakeAsync(() => {
    const { fixture, fields, examples } = render();
    tick(550);
    fixture.detectChanges();
    expect(examples()[0].length).toBeGreaterThan(1);
    expect(examples().slice(1)).toEqual(['', '']);
    tick(5000);
    fixture.detectChanges();
    expect(examples().every(Boolean)).toBeTrue();
    expect(fields.every(field => field.value === '')).toBeTrue();
    fixture.destroy();
  }));

  it('pauses on focus and cancels the previous sequence on a mode change', fakeAsync(() => {
    const { fixture, fields, examples } = render();
    fields[0].dispatchEvent(new Event('focusin', { bubbles: true }));
    fixture.detectChanges();
    tick(1200);
    fixture.detectChanges();
    expect(examples()).toEqual(['', '', '']);
    fields[0].dispatchEvent(new Event('focusout', { bubbles: true }));
    fixture.componentInstance.mode = 'login';
    fixture.detectChanges();
    tick(500);
    fixture.detectChanges();
    expect(examples()[0]).toBe('');
    expect(examples()[1]).not.toBe('');
    fixture.destroy();
  }));

  it('respects reduced motion at startup and when the preference changes', fakeAsync(() => {
    const { fixture, media, examples } = render(true);
    tick(1100);
    fixture.detectChanges();
    expect(examples()).toEqual(['', '', '']);
    media.matches = false;
    media.dispatchEvent(new Event('change'));
    tick(500);
    fixture.detectChanges();
    expect(examples()[0]).not.toBe('');
    media.matches = true;
    media.dispatchEvent(new Event('change'));
    tick(500);
    fixture.detectChanges();
    expect(examples()).toEqual(['', '', '']);
    fixture.destroy();
  }));
});
