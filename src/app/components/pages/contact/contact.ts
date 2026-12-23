import { Component, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { TranslateModule } from '@ngx-translate/core';

@Component({
  standalone: true,
  selector: 'app-contact',
  imports: [CommonModule, TranslateModule],
  templateUrl: './contact.html',
  styleUrls: ['./contact.scss'],
})
export class ContactComponent {
  readonly email = 'thegarrisonsystem@gmail.com';

  readonly links = [
    { key: 'github', href: 'https://github.com/lautaro-peralta/garrsys', icon: 'code' },
    { key: 'utn', href: 'https://www.frro.utn.edu.ar/', icon: 'school' },
  ];
}
