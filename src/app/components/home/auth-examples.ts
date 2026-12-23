import { Directive, effect, input, signal } from '@angular/core';

const loginEmails = [
  'anakinskywalker@theforce.com', 'lukeskywalker@jedi.com', 'leia@rebellion.com',
  'obiwan@jedi.com', 'yoda@dagobah.com', 'darthvader@empire.com',
  'hansolo@falcon.com', 'chewie@kashyyyk.com',
];
const registerExamples = [
  { username: 'Frodo Baggins', email: 'frodo@shire.com' },
  { username: 'Gandalf The Grey', email: 'gandalf@istari.com' },
  { username: 'Aragorn', email: 'aragorn@gondor.com' },
  { username: 'Legolas', email: 'legolas@woodland.com' },
  { username: 'Gimli', email: 'gimli@erebor.com' },
  { username: 'Boromir', email: 'boromir@gondor.com' },
];
const passwordExamples = [
  'May_The_Force_2024', 'UseTheForce123!', 'DarkSide_Rules', 'Jedi_Master_77',
  'RebelAlliance!', 'Imperial_Order', 'Millennium_Falcon', 'Wookiee_Power!',
];

const blank = { username: '', email: '', password: '' };

// The form owns the animation. Switching modes or entering verification destroys it.
// Only placeholder bindings receive these strings, never the form controls.
@Directive({
  selector: 'form[authExamples]',
  exportAs: 'authExamples',
  host: {
    '(focusin)': 'focused.set(true)',
    '(focusout)': 'focused.set(false)',
  }
})
export class AuthExamples {
  readonly authExamples = input.required<'login' | 'register'>();
  readonly focused = signal(false);
  readonly text = signal(blank);

  constructor() {
    effect(onCleanup => {
      const mode = this.authExamples();
      this.text.set(blank);
      if (this.focused() || typeof matchMedia === 'undefined') return;

      const motion = matchMedia('(prefers-reduced-motion: reduce)');
      let timer: ReturnType<typeof setTimeout>;
      let index = 0;
      let count = 0;
      let deleting = false;

      const tick = () => {
        const { username, email } = mode === 'register'
          ? registerExamples[index % registerExamples.length]
          : { username: '', email: loginEmails[index % loginEmails.length] };
        const password = passwordExamples[index % passwordExamples.length];
        const length = username.length + email.length + password.length;
        count += deleting ? -1 : 1;
        this.text.set({
          username: username.slice(0, count),
          email: email.slice(0, Math.max(0, count - username.length)),
          password: password.slice(0, Math.max(0, count - username.length - email.length)),
        });

        let delay = deleting ? 60 : 110;
        if (count === length) {
          deleting = true;
          delay = 3000;
        } else if (count === 0) {
          index++;
          deleting = false;
          delay = 800;
        }
        timer = setTimeout(tick, delay);
      };

      const update = () => {
        clearTimeout(timer);
        this.text.set(blank);
        if (!motion.matches && !document.hidden) tick();
      };
      update();
      motion.addEventListener('change', update);
      document.addEventListener('visibilitychange', update);
      onCleanup(() => {
        clearTimeout(timer);
        motion.removeEventListener('change', update);
        document.removeEventListener('visibilitychange', update);
      });
    });
  }
}
