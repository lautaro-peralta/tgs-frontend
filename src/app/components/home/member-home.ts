import { Component, computed, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslateModule } from '@ngx-translate/core';
import { Role, User } from '../../models/user/user.model';

const sales = { key: 'sales', route: '/venta', icon: 'receipt_long' };
const products = { key: 'products', route: '/producto', icon: 'inventory_2' };
const purchases = { key: 'purchases', route: '/mis-compras', icon: 'shopping_bag' };
const help = { key: 'help', route: '/faqs', icon: 'help' };

@Component({
  selector: 'app-member-home',
  standalone: true,
  imports: [RouterLink, TranslateModule],
  templateUrl: './member-home.html',
  styleUrl: './member-home.scss',
})
export class MemberHomeComponent {
  readonly member = input.required<User>();
  readonly name = computed(() => {
    const { person, username } = this.member();
    return person?.name?.trim().split(/\s+/)[0] || username;
  });

  // Las cuentas de gestión también pueden tener los roles USER y CLIENT.
  readonly shortcuts = computed(() => {
    const { roles } = this.member();
    if (roles.includes(Role.ADMIN) || roles.includes(Role.DISTRIBUTOR)) {
      return [sales, products, { key: 'clients', route: '/cliente', icon: 'groups' }];
    }
    if (roles.includes(Role.PARTNER)) {
      return [
        products,
        { key: 'decisions', route: '/decision', icon: 'how_to_vote' },
        { key: 'reviews', route: '/revisiones-mensuales', icon: 'calendar_month' },
      ];
    }
    if (roles.includes(Role.AUTHORITY)) {
      return [sales, { key: 'agreements', route: '/acuerdos-clandestinos', icon: 'handshake' }, help];
    }
    if (roles.includes(Role.CLIENT) || roles.includes(Role.USER)) {
      return [{ key: 'store', route: '/tienda', icon: 'storefront' }, purchases, help];
    }
    return [purchases, help, { key: 'contact', route: '/contactanos', icon: 'support_agent' }];
  });
}
