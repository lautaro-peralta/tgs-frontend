# TGS Frontend

[![CI](https://github.com/lautaro-peralta/tgs-frontend/actions/workflows/ci.yml/badge.svg)](https://github.com/lautaro-peralta/tgs-frontend/actions/workflows/ci.yml)

Web client of **The Garrison System**, a sales management system themed after
*Peaky Blinders*. **[Live demo](https://garrsys.vercel.app)** (the API sleeps
when idle, so the first request can take about a minute).

It is one half of a university project; the [GarrSYS](https://github.com/lautaro-peralta/garrsys)
repository has the architecture and the team. This copy follows
[Tsplivalo/TGS-Frontend](https://github.com/Tsplivalo/TGS-Frontend), where Tomás
Splivalo leads the frontend, and is the one deployed to Vercel.

**Stack:** Angular 20 (standalone components, signals) · TypeScript · ECharts ·
ngx-translate (English and Spanish) · SCSS

## Run it

You need Node 24, pnpm 11.25.0, and the [backend](https://github.com/lautaro-peralta/tgs-backend)
on port 3000.

```bash
pnpm install --frozen-lockfile --ignore-scripts
pnpm start      # http://localhost:4200, with /api proxied to the backend
```

## Tests

```bash
pnpm test:ci    # unit tests, in Chrome
pnpm i18n:check # both languages have the same keys
pnpm exec cypress install  # only for trusted local test environments
pnpm e2e        # Cypress, with the app running
```

CI runs the first two and the production build on every pull request.

## How it works

- **Session:** the access and refresh tokens live in HttpOnly cookies, out of
  reach of JavaScript. [`auth.interceptor.ts`](src/app/interceptors/auth.interceptor.ts)
  refreshes an expired token once, queues the requests that arrive meanwhile and
  retries them.
- **Roles:** each route declares who can open it, and the
  [guards](src/app/guards/auth.guard.ts) wait for the session to be restored
  before deciding.
- **Long lists:** screens filter and add up in the browser.
  [`full-list.interceptor.ts`](src/app/interceptors/full-list.interceptor.ts)
  fetches the remaining pages when the API says a list is cut short.
- **Sales forecast:** monthly reviews fit a linear regression to past sales and
  show its 95% prediction interval.

## Full documentation (in Spanish)

[Index](docs/00-INDEX.md) · [Setup](docs/01-SETUP.md) ·
[Architecture](docs/02-ARCHITECTURE.md) · [Routing and guards](docs/03-ROUTING-AND-GUARDS.md) ·
[Authentication](docs/04-AUTH-FLOW.md) · [Services](docs/05-SERVICES-AND-MODELS.md) ·
[Design system](docs/07-DESIGN-SYSTEM.md) · [i18n](docs/08-I18N.md)
