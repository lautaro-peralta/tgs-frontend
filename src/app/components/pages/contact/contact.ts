import { Component } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslateModule } from '@ngx-translate/core';

const projectEmail = 'mailto:thegarrisonsystem@gmail.com';

@Component({
  standalone: true,
  selector: 'app-contact',
  imports: [RouterLink, TranslateModule],
  templateUrl: './contact.html',
  styleUrls: ['./contact.scss'],
})
export class ContactComponent {
  readonly channels = [
    { key: 'email', href: projectEmail, icon: 'mail' },
    { key: 'phone', href: 'tel:+543415551234', icon: 'call' },
    { key: 'whatsapp', href: 'https://wa.me/5493415551234', icon: 'chat' },
  ];

  readonly links = [
    { key: 'github', href: 'https://github.com/lautaro-peralta/garrsys', icon: 'code' },
    { key: 'utn', href: 'https://www.frro.utn.edu.ar/', icon: 'school' },
    { key: 'techSupport', href: projectEmail, icon: 'support_agent' },
  ];
}
