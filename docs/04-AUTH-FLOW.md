# 04 — Sistema de Autenticación

## Estrategia de Sesión

La autenticación se basa en **HTTP-only cookies** gestionadas por el backend. El cliente JavaScript nunca accede directamente a los tokens JWT; el navegador los envía automáticamente en cada petición gracias a `withCredentials: true`. Esto protege contra ataques XSS que intenten robar tokens del almacenamiento del navegador.

El estado de sesión del lado del cliente se mantiene en `AuthService` mediante **Angular Signals**, sin persistencia local. Al recargar la página, el servicio consulta al backend para restaurar la sesión a partir de la cookie existente.

---

## AuthService

**Ubicación**: `src/app/services/auth/auth.ts`

`AuthService` es el único punto de verdad del estado de autenticación en el frontend. Es un singleton (`providedIn: 'root'`) que expone el estado como Signals de solo lectura.

### Signals y Valores Derivados

| Propiedad | Tipo | Descripción |
|-----------|------|-------------|
| `user` | `Signal<User \| null>` | Usuario autenticado. `null` si no hay sesión. |
| `isAuthenticated` | `computed<boolean>` | Derivado de `user !== null`. |
| `currentRoles` | `computed<Role[]>` | Roles del usuario activo. Array vacío si no hay sesión. |
| `profileCompleteness` | `computed<number>` | Porcentaje de completitud del perfil (0–100). |
| `emailVerified` | `computed<boolean>` | Si el usuario confirmó su dirección de email. |
| `isVerified` | `computed<boolean>` | Si un administrador verificó manualmente al usuario. |
| `hasPersonalInfo` | `computed<boolean>` | Si el usuario completó sus datos personales (DNI, teléfono, dirección). |
| `canRequestVerification` | `computed<boolean>` | Si cumple los requisitos para solicitar verificación administrativa. |

### Cálculo de `profileCompleteness`

El porcentaje se obtiene prioritariamente del backend. Si no está disponible, se calcula localmente con la misma lógica:

```
 25%  →  Cuenta creada (valor base)
+25%  →  Email verificado (emailVerified = true)
+50%  →  Datos personales completos (hasPersonalInfo = true)
────
100%  →  Perfil completo
```

### Métodos de la API del Servicio

```typescript
login(credentials: LoginRequest): Observable<User>
// POST /api/auth/login — Inicia sesión y actualiza el estado interno.

register(data: RegisterRequest): Observable<User>
// POST /api/auth/register — Registra un usuario y lo deja autenticado.

logout(): Observable<void>
// DELETE /api/auth/logout — Invalida la cookie en el servidor y limpia el estado local.

refresh(): Observable<User>
// POST /api/auth/refresh — Solicita un nuevo access token usando el refresh token de la cookie.
// Actualiza el estado interno con los datos del usuario renovados.

refreshIfStale(maxAgeMs: number): void
// Ejecuta refresh() solo si el último sync con el backend supera el umbral de antigüedad.
// Usado por roleGuard para mantener roles actualizados sin forzar re-login.
```

---

## Interceptor HTTP de Autenticación

**Ubicación**: `src/app/interceptors/auth.interceptor.ts`

El interceptor se registra globalmente como `HttpInterceptorFn` en `app.config.ts`. Su responsabilidad principal es gestionar los errores `401 Unauthorized` de forma transparente, intentando renovar el token antes de fallar definitivamente.

### Árbol de Decisión ante un Error 401

```
Request HTTP → responde 401
        │
        ├─► ¿URL de verificación de email?    → Sí  → Propagar error (ruta pública)
        │
        ├─► ¿Primera navegación sin completar? → Sí  → Propagar error (estado inicial)
        │
        ├─► ¿Endpoint de auth propio?          → Sí  → Propagar error (evita bucle)
        │   (/login, /register, /refresh, /logout)
        │
        ├─► ¿Refresh ya en curso?              → Sí  → Encolar request y esperar resultado
        │
        └─► Iniciar refresh
                │
                ├─► Éxito → Reintentar el request original con la nueva sesión
                │
                └─► Error → Limpiar sesión + redirigir a /
```

### Gestión de Requests Concurrentes

Si varios requests fallan con 401 simultáneamente, solo uno inicia el proceso de refresh. Los demás se encolan mediante un array de callbacks:

```typescript
let isRefreshing = false;
let pendingRequests: Array<() => void> = [];
```

Una vez que el refresh completa exitosamente, `processPendingRequests()` ejecuta todos los callbacks encolados, reintentando cada request original. Este mecanismo evita múltiples llamadas a `/api/auth/refresh` en paralelo y garantiza que todos los requests fallidos se recuperen de forma ordenada.

---

## Ciclos de Vida de Autenticación

### Login

```
Usuario envía credenciales
    ↓
AuthService.login({ email, password })
    ↓
POST /api/auth/login
    ↓
Backend: valida credenciales, genera tokens, setea HTTP-only cookies
    ↓
Respuesta: datos del usuario (sin tokens en el body)
    ↓
AuthService: userSignal.set(responseData.user)
    ↓
Signals derivados se recalculan automáticamente
    ↓
Router navega según los roles del usuario
```

### Registro y verificación

La API recibe el alta en `POST /api/auth/register`. Una cuenta existente se conserva.
En producción hace falta confirmar el correo antes de iniciar sesión. Si el envío
falla, la pantalla ofrece un reintento inmediato. Tras un envío correcto el
contador de reenvío es de 120 segundos.

La aplicación maneja la ruta `/verify-email/:token`. La API verifica el enlace
una sola vez en `GET /api/email-verification/verify/:token` y exige que la cuenta,
el correo y el plazo de 15 minutos sigan vigentes. Los formularios conservan
las credenciales solo en memoria mientras esperan. Al volver a abrir la web
se eliminan los datos heredados de versiones anteriores.

### Recuperación

La solicitud devuelve un mensaje genérico. El enlace contiene un secreto de
un solo uso en el fragmento y vence a los 30 minutos. Al completar el cambio
de contraseña, la API invalida las sesiones anteriores de la cuenta.

### Cierre

La interfaz espera confirmación de la API. El cierre invalida la sesión y
elimina su indicador local. Las demás pestañas reciben la señal de cierre.
El carrito queda separado por cuenta y pestaña.

## Modelo de Datos: Usuario

```typescript
interface User {
  id: string;
  username: string;
  email: string;
  roles: Role[];
  isActive: boolean;
  isVerified: boolean;       // Verificación manual por administrador
  emailVerified: boolean;    // Confirmación del email por el usuario
  profileCompleteness: number;
  hasPersonalInfo: boolean;
  createdAt: string;
  updatedAt: string;
  lastLoginAt?: string;
  person?: PersonInfo | null;
}

interface PersonInfo {
  dni: string;
  name: string;
  email: string;
  phone: string;
  address: string;
}

enum Role {
  ADMIN       = 'ADMIN',
  PARTNER     = 'PARTNER',
  DISTRIBUTOR = 'DISTRIBUTOR',
  CLIENT      = 'CLIENT',
  USER        = 'USER',
  AUTHORITY   = 'AUTHORITY',
}
```

---

## Consideraciones de Seguridad

**HTTP-only cookies**: Los tokens nunca son accesibles desde JavaScript, limitando la exposición de los tokens a scripts. El navegador los gestiona y envía automáticamente.

**`withCredentials: true`**: Todas las peticiones al backend incluyen este flag para que el navegador adjunte las cookies de dominio cruzado (aplica en desarrollo donde frontend y backend están en puertos distintos).

**Exclusión del refresh en endpoints de auth**: El interceptor identifica y excluye los endpoints `/login`, `/register`, `/refresh` y `/logout` del ciclo de refresh automático para evitar bucles infinitos.
