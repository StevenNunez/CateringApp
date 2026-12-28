# Sistema de diseño de CateringApp

Una sola fuente de verdad para colores, tipografía y componentes.

- **Colores:** `tailwind.config.js`.
- **Tipografía y componentes:** `src/index.css` (capa `@layer components`).

Antes de escribir una clase de Tailwind "a mano" para un botón, una tarjeta o un aviso, usa la clase del sistema.

## 1. Paleta

La marca es cálida: crema, naranja tostado y oliva.

| Token | Uso | Color |
|---|---|---|
| `background` | Fondo de la página | #F3EFE7 crema |
| `surface` | Tarjetas, paneles, modales | #FAF8F4 |
| `secondary` | Rellenos suaves, chips sin elegir | #E7E3DA |
| `line` | Bordes y separadores | #DAD4C8 |
| `foreground` | Texto principal | #0C0A09 |
| `muted` | Texto secundario (5,4:1 sobre el fondo) | #696059 |
| `primary` | **Rellenos** de marca: botón principal, chip activo | #D79260 |
| `primary-ink` | **Texto** naranja: precios, links, íconos | #9C4B1C |
| `primary-soft` | Fondo suave de marca (hoy en el calendario, ícono de pasos) | #F8E7D7 |
| `accent` | Oliva decorativo (sin texto encima) | #90994D |
| `accent-ink` | Oliva con texto blanco encima: casillas marcadas, progreso, "Ver mi pedido" | #5D642B |
| `success` / `success-soft` | Pagado, guardado, vegetariano | verde |
| `warning` / `warning-soft` | Pendiente, falta algo, avisos | ámbar oscuro |
| `danger` / `danger-soft` | Errores, cancelado, eliminar | rojo |
| `info` / `info-soft` | Transferencia informada, Mercado Pago, avisos neutros | azul |

### Reglas de color

1. **Nunca** uses texto `text-primary` sobre el crema: tiene contraste 2,2:1 y no se lee. Usa `text-primary-ink` (5,3:1).
2. Sobre `bg-primary` el texto va en `text-foreground`, nunca blanco.
3. El texto blanco solo va sobre `accent-ink`, `danger`, `info` o `success`; todos pasan 4,5:1.
4. No uses colores sueltos de Tailwind (`red-500`, `amber-50`, `sky-600`…). Cada estado tiene su token. Ejemplos: `bg-warning-soft text-warning`, `border-danger/30`.
5. Para estados de pedido usa `getStatusColor()` (`src/constants/orderStatus.js`). Da fondo suave con texto oscuro del mismo tono.

## 2. Tipografía

- **Títulos:** Playfair Display (600 y 700).
- **Texto:** Inter (400, 500, 600 y 700).

Ambas se cargan en `index.html`.

| Clase | Para | Estilo |
|---|---|---|
| `.title-page` | Un solo `<h1>` por página | 30 a 36 px, Playfair bold |
| `.title-section` | Secciones (`<h2>`) | 24 px, Playfair bold |
| `.title-card` | Títulos de tarjetas (`<h3>`) | 18 px, Playfair semibold |
| `.eyebrow` | Etiqueta pequeña sobre un título ("ALMUERZO", "PASO 1") | 12 px, mayúsculas |
| `.lead` | Bajada bajo el título de página | 16 a 18 px, color muted |
| `.price` | Todo precio | semibold, números tabulares, primary-ink |
| `.link` | Links dentro de un texto | primary-ink subrayado |

**Mayúsculas:** se escribe como en una oración ("Mis pedidos", "Crear producto", "Iniciar sesión"). No se usa "Mis Pedidos". Los nombres propios y de menús mantienen su mayúscula.

## 3. Componentes

### Botones

Todos los botones miden al menos 44 px de alto, el tamaño mínimo para el dedo.

| Clase | Cuándo |
|---|---|
| `.btn-primary` | La acción principal de la pantalla (una por zona) |
| `.btn-secondary` | Acciones secundarias: Editar, Cancelar, Copiar, Imprimir |
| `.btn-ghost` | Acción discreta sin borde |
| `.btn-danger` | Confirmar algo destructivo **dentro de un diálogo** |
| `.btn-danger-ghost` | Botón "Eliminar" en listas (rojo, pero sin gritar) |
| `.btn-sm` | Variante compacta (36 px) para filas densas del panel |
| `.btn-icon` | Botón cuadrado de 44 px para íconos y los − / + |

Para un botón de otro color usa `.btn` como base. Ejemplo: `btn bg-info text-white` (Mercado Pago).

### Superficies

- `.card`: tarjeta con fondo `surface`, borde suave y sombra `shadow-card`. Al pasar el mouse, `hover:shadow-card-hover`.
- `.panel`: caja con borde, sin sombra; para formularios y filtros.

### Formularios

- `.label`: etiqueta sobre el campo. Siempre visible; no usamos etiquetas flotantes.
- `.input`: input, select y textarea de 44 px, con foco naranja oscuro. Para un ancho fijo, agrega `w-24`, `w-auto`, etc.
- **Subir foto:** el `<input type="file">` va oculto (`sr-only`). Un `<label htmlFor>` con estilo `.btn-secondary` hace de botón: "Subir foto" o "Cambiar foto".

### Chips, badges y avisos

- `.chip` / `.chip-active`: filtros de tipo de servicio.
- `.badge`: estados y etiquetas pequeñas. Ejemplo: `badge bg-success-soft text-success`.
- `.notice-warning`, `.notice-danger`, `.notice-success`, `.notice-info`: avisos en bloque dentro de la página.
- Toasts (react-toastify): usan los mismos colores de estado (`index.css`).

### Panel de administración

- Las pestañas se deslizan horizontalmente en el celular y se ordenan en filas desde 640 px.
- Pedidos:
  - En el celular se ven como tarjetas.
  - Desde 768 px se agrega la tabla resumen sobre las tarjetas de detalle.
- El calendario usa `className="admin-calendar"`: los colores de la marca, sin fines de semana en rojo.

## 4. Espaciado y forma

- **Contenedor de página:** `container mx-auto px-4 py-10 md:py-14`.
- **Radios:**
  - Botones e inputs: `rounded-lg`.
  - Tarjetas: `rounded-card` (12 px).
  - Chips y badges: `rounded-full`.
- **Separación:** entre tarjetas `gap-4` a `gap-6`; dentro de una tarjeta `space-y-3` a `space-y-4`.

## 5. Accesibilidad

- **Contraste:** texto normal 4,5:1 como mínimo. Los tokens `*-ink`, `muted` y los de estado ya cumplen.
- **Foco:** `:focus-visible` muestra un contorno naranja oscuro; no lo quites.
- **Íconos:**
  - Los decorativos llevan `aria-hidden="true"`.
  - Los botones que solo tienen ícono llevan `aria-label`.
- **Movimiento:** se respeta `prefers-reduced-motion`.

## 6. Pendiente

- **Fotos reales de los platos.** Hoy cada categoría usa la misma ilustración. Subir una foto por plato desde *Panel → Productos → Subir foto* es la mejora visual más grande que queda.
- **Datos de contacto reales y redes sociales:** se cambian en `src/constants/contact.js`. Una red con URL vacía no se muestra.
