---
name: VLT Royale · Panel de administración
description: Interfaz de trabajo con fondo blanco, controles de alto contraste y acentos de marca en verde.
colors:
  brand: "#0b4a3a"
  brand-hover: "#07392d"
  brand-soft: "#e4f1eb"
  accent: "#13664f"
  bar: "#19775c"
  good: "#176346"
  good-bg: "#e8f4ed"
  bad: "#a92924"
  bad-bg: "#fff0ee"
  warn: "#7b4e08"
  warn-bg: "#fff5df"
  surface: "#ffffff"
  bg: "#f5f6f8"
  hover: "#eceff2"
  ink: "#192127"
  mute: "#515d68"
  line: "#dce1e6"
  field-border: "#b7c1cb"
  switch-off: "#7b8691"
  lobby-rock: "#111b17"
  lobby-moss: "#1c2922"
  lobby-fern: "#24382d"
  lobby-mist: "#f7f3e8"
  lobby-muted: "#b7c6b7"
  lobby-brass: "#f2cf83"
typography:
  lobby-display:
    fontFamily: "'Barlow Condensed', 'Lilita One', system-ui, sans-serif"
    fontSize: "96px"
    fontWeight: 800
    lineHeight: 0.9
    letterSpacing: "-.025em"
  lobby-body:
    fontFamily: "Nunito, system-ui, -apple-system, 'Segoe UI', sans-serif"
    fontSize: "16px"
    fontWeight: 700
    lineHeight: 1.55
  lobby-brand:
    fontFamily: "'Lilita One', system-ui, sans-serif"
    fontSize: "22px"
    fontWeight: 400
  cover-classic:
    fontFamily: "Georgia, serif"
  cover-neon:
    fontFamily: "Impact, 'Arial Narrow', sans-serif"
  cover-ocean:
    fontFamily: "'Palatino Linotype', Georgia, serif"
  cover-samurai:
    fontFamily: "'Yu Mincho', Georgia, serif"
  cover-sweet:
    fontFamily: "'Arial Rounded MT Bold', 'Trebuchet MS', sans-serif"
  headline:
    fontFamily: "Inter, system-ui, -apple-system, 'Segoe UI', sans-serif"
    fontSize: "26px"
    fontWeight: 700
    lineHeight: 1.2
    letterSpacing: "-.025em"
  title:
    fontFamily: "Inter, system-ui, -apple-system, 'Segoe UI', sans-serif"
    fontSize: "16px"
    fontWeight: 650
  body:
    fontFamily: "Inter, system-ui, -apple-system, 'Segoe UI', sans-serif"
    fontSize: "14px"
    fontWeight: 400
    lineHeight: 1.45
  action:
    fontFamily: "Inter, system-ui, -apple-system, 'Segoe UI', sans-serif"
    fontSize: "14px"
    fontWeight: 600
  label:
    fontFamily: "Inter, system-ui, -apple-system, 'Segoe UI', sans-serif"
    fontSize: "13px"
    fontWeight: 600
  status:
    fontFamily: "Inter, system-ui, -apple-system, 'Segoe UI', sans-serif"
    fontSize: "12px"
    fontWeight: 600
  metric:
    fontFamily: "Inter, system-ui, -apple-system, 'Segoe UI', sans-serif"
    fontSize: "24px"
    fontWeight: 700
  mono:
    fontFamily: "'JetBrains Mono', ui-monospace, Consolas, monospace"
    fontSize: "12px"
  game-symbol-cover:
    fontFamily: "'Segoe UI Emoji', 'Apple Color Emoji', 'Noto Color Emoji', sans-serif"
    fontSize: "30px"
  game-symbol-replay:
    fontFamily: "'Segoe UI Emoji', 'Apple Color Emoji', 'Noto Color Emoji', sans-serif"
    fontSize: "20px"
rounded:
  control: "8px"
  panel: "12px"
  pill: "999px"
spacing:
  4px: "4px"
  6px: "6px"
  8px: "8px"
  12px: "12px"
  16px: "16px"
  20px: "20px"
  24px: "24px"
  page-gutter: "32px"
components:
  button-primary:
    backgroundColor: "{colors.brand}"
    textColor: "{colors.surface}"
    typography: "{typography.action}"
    rounded: "{rounded.control}"
    padding: "8px 14px"
  button-primary-hover:
    backgroundColor: "{colors.brand-hover}"
  button-secondary:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    typography: "{typography.action}"
    rounded: "{rounded.control}"
    padding: "8px 14px"
  button-ghost:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    typography: "{typography.action}"
    rounded: "{rounded.control}"
    padding: "8px 14px"
  button-ghost-compact:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    typography: "{typography.label}"
    rounded: "{rounded.control}"
    padding: "5px 10px"
  button-disabled:
    backgroundColor: "{colors.bg}"
    textColor: "{colors.mute}"
  input:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.control}"
    padding: "8px 12px"
  input-disabled:
    backgroundColor: "{colors.bg}"
    textColor: "{colors.mute}"
  nav-item:
    textColor: "{colors.mute}"
    rounded: "{rounded.control}"
    padding: "8px 10px"
  nav-item-hover:
    backgroundColor: "{colors.hover}"
    textColor: "{colors.ink}"
  nav-item-current:
    backgroundColor: "{colors.brand-soft}"
    textColor: "{colors.brand}"
  chip-neutral:
    backgroundColor: "{colors.bg}"
    textColor: "{colors.mute}"
    typography: "{typography.status}"
    rounded: "{rounded.pill}"
    padding: "3px 8px"
  chip-positive:
    backgroundColor: "{colors.good-bg}"
    textColor: "{colors.good}"
    typography: "{typography.status}"
    rounded: "{rounded.pill}"
    padding: "3px 8px"
  chip-warning:
    backgroundColor: "{colors.warn-bg}"
    textColor: "{colors.warn}"
    typography: "{typography.status}"
    rounded: "{rounded.pill}"
    padding: "3px 8px"
  chip-negative:
    backgroundColor: "{colors.bad-bg}"
    textColor: "{colors.bad}"
    typography: "{typography.status}"
    rounded: "{rounded.pill}"
    padding: "3px 8px"
  switch:
    backgroundColor: "{colors.switch-off}"
    rounded: "{rounded.pill}"
    height: "24px"
    width: "42px"
  switch-on:
    backgroundColor: "{colors.accent}"
  card:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.panel}"
  terminal-card:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.panel}"
    padding: "16px"
  dialog:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.panel}"
---

# Sistema de diseño · VLT Royale

## Overview

**Creative North Star: "Mesa de trabajo"**

El panel de administración organiza terminales, cobros y datos de juego sobre una superficie blanca. La navegación gris, los títulos alineados y las divisiones finas ayudan a localizar una vista y comparar sus datos.

El verde identifica la marca, las acciones primarias y la sección activa. Los bordes de los campos y el contraste de sus valores permiten leer los formularios durante la edición y en estados deshabilitados.

**Key Characteristics:**

- Superficie de trabajo blanca y navegación en gris claro.
- Controles con contorno visible y foco de teclado verde.
- Cifras tabulares y estados con etiquetas de texto.

## Colors

### Primary

- **Verde de marca (`brand`)** para acciones primarias, enlaces y texto de la sección activa. Al pasar el puntero sobre una acción primaria se usa `brand-hover`.
- **Verde suave (`brand-soft`)** para el fondo de la sección activa y la selección de texto.
- **Verde de interacción (`accent`)** para el foco, el cursor de escritura y las casillas y conmutadores activos. `bar` identifica las series de datos positivas y la distribución.

### Neutral

- **Blanco (`surface`)** en el área de trabajo, la barra superior, los paneles y los controles. También se usa como texto sobre el verde de marca.
- **Gris claro (`bg`)** en la barra lateral, el fondo del acceso, los encabezados de tabla y los controles deshabilitados. `hover` destaca los elementos de navegación al pasar el puntero.
- **Tinta (`ink`)** para valores, títulos y texto principal. **Gris de lectura (`mute`)** para texto secundario, marcadores de posición y valores deshabilitados.
- **Línea de división (`line`)** para bordes de panel, separadores y botones secundarios. **Borde de campo (`field-border`)** para distinguir las áreas de entrada sobre fondo blanco.

Los estados usan sus pares de texto y fondo (`good` y `good-bg`, `warn` y `warn-bg`, `bad` y `bad-bg`). El rojo también identifica acciones destructivas, errores y barras negativas.

## Typography

Inter es la familia principal, con respaldo del sistema. JetBrains Mono distingue semillas, identificadores, hashes y PIN. Los importes, porcentajes y conteos de tablas e indicadores usan cifras tabulares.

Los símbolos de los juegos usan Segoe UI Emoji, Apple Color Emoji o Noto Color Emoji según el sistema. Aparecen a 30px en las portadas y a 20px en la cuadrícula de reproducción. Los iconos de interfaz se dibujan con trazos SVG.

- **Título de vista** (26px, peso 700) y **título de panel** (16px, peso 650) marcan la jerarquía. El título de vista pasa a 23px en pantallas de hasta 560px.
- **Texto de interfaz** (14px) para contenido y controles. **Etiquetas de formulario** (13px, peso 600) encima del valor. **Etiquetas de estado y encabezados de tabla** (12px, peso 600) para lectura compacta.
- **Indicador principal** (24px, peso 700) para las cifras del dashboard. Los indicadores de la barra superior usan el tamaño base.

## Layout

En escritorio, la barra lateral ocupa 228px y la barra superior tiene una altura mínima de 64px. Ambas permanecen visibles al desplazar el área de contenido, que mide hasta 1504px de ancho. La barra superior y el contenido comparten el margen horizontal de página (32px).

A partir de 900px de ancho hacia abajo, la barra lateral abre sobre el contenido y el margen pasa a 20px. El menú mueve el foco al enlace actual al abrirse y devuelve el foco al disparador al cerrarse. Hasta 560px, el margen se reduce a 16px, la cuadrícula de indicadores pasa de cuatro a dos columnas y los campos de formulario pasan a texto de 16px. Hasta 600px, el buscador de terminales ocupa todo el ancho y la tabla de retiros admite ajuste de línea. Con puntero grueso, las acciones y el buscador de terminales alcanzan una altura mínima de 44px.

Las tablas anchas se desplazan dentro de su panel. Sus encabezados llevan fondo gris claro, los importes se alinean a la derecha y las divisiones horizontales separan las filas.

## Elevation & Depth

La superficie base, los paneles y los indicadores se organizan con bordes finos. Los diálogos, las notificaciones y el menú de terminal usan la sombra de superposición (`0 16px 48px rgb(25 33 39 / 22%)`). El fondo tras un diálogo o el menú móvil usa tinta al 44 % de opacidad.

Los conmutadores y los avisos usan transiciones breves. Con la preferencia de movimiento reducido, se desactivan las transiciones del conmutador, la ayuda flotante y las notificaciones.

## Shapes

Los controles y los botones de icono tienen esquinas de 8px. Los paneles, las tarjetas y los diálogos usan 12px de radio. Las etiquetas de estado y los conmutadores son cápsulas. El contorno de los controles mide 1px y el de foco visible mide 2px.

## Components

### Botones

La acción primaria usa texto blanco sobre verde oscuro. El botón secundario usa superficie blanca, texto de tinta y el mismo contorno sutil de los paneles. La variante discreta mantiene el texto de tinta y un borde transparente. La altura mínima de base es 40px y la variante compacta mide al menos 34px. Al pasar el puntero, el primario oscurece el verde y los botones neutros toman el fondo gris claro. El foco de teclado se dibuja 3px fuera del contorno. El estado deshabilitado usa fondo gris, borde suave y texto secundario.

### Campos

Los campos de texto, listas de selección y áreas de texto usan superficie blanca, borde de campo, texto de tinta y altura mínima de 40px. El foco cambia el borde a verde y dibuja el contorno 2px hacia fuera. La validación nativa tras la interacción y `aria-invalid="true"` marcan el borde en rojo. El texto deshabilitado conserva la opacidad completa sobre fondo gris.

### Navegación

Los enlaces laterales combinan iconos de trazo de 18px y texto, con altura mínima de 42px. El elemento actual lleva `aria-current="page"`, fondo verde suave y texto verde de peso 700. Los demás enlaces usan texto secundario y ganan contraste al pasar el puntero.

### Arqueo de caja

El arqueo alinea bolívares y dólares en columnas y presenta primero los conceptos que forman el efectivo esperado. Las recargas electrónicas se muestran en una tabla propia, agrupadas por medio, cuenta y moneda. En el cierre impreso se incluyen el arqueo, las recargas electrónicas, las denominaciones y los asientos disponibles. Las diferencias y las solicitudes de aprobación usan el estado ámbar.

### Etiquetas de estado

Cada etiqueta lleva texto y un par de colores. El verde corresponde a estados positivos, el gris a neutros, el ámbar a advertencias y el rojo a problemas. Las tarjetas de terminal agregan un punto del mismo color que la etiqueta.

### Conmutadores

El conmutador de juegos usa una pista gris o verde (42px por 24px) y un indicador circular blanco (18px). El indicador cambia de posición y `aria-checked` refleja el estado. Durante la actualización, el control se deshabilita y se atenúa.

### Paneles y tarjetas

Los paneles blancos tienen un borde suave de 1px. El encabezado y el cuerpo usan un margen interior de 16px por 20px. Las tablas ocupan el ancho interior completo. Una tarjeta de terminal presenta el nombre y el estado arriba, el saldo en cifras tabulares y una fila inferior de acciones separada por una línea. El menú de terminal resalta en rojo la acción de cerrar sesión.

### Diálogos

El diálogo nativo reúne un título de 18px, un botón de cierre con etiqueta accesible y un cuerpo con desplazamiento propio. El ancho se limita a 540px para formularios y a 820px para detalle. El formulario coloca las acciones alineadas a la derecha y presenta errores en una región de alerta.

## Do's and Don'ts

- Usa blanco como fondo de trabajo y reserva el verde para la marca, las acciones primarias, la selección y los estados pertinentes.
- Usa el borde de campo y conserva visibles los valores al deshabilitar los campos.
- Acompaña el color de estado con un texto y conserva el contorno de foco visible.
- Alinea los importes a la derecha y usa cifras tabulares para facilitar su comparación.

## Inicio · Páramo de Mérida

El hero abre al amanecer, con la tragamonedas de latón y una ruleta entre frailejones. El valle en sombra deja espacio para el título y la acción demo. Hasta 900 px se usa un encuadre más cerrado del gabinete y el texto pasa debajo de la escena. La entrada ocurre una vez y el contenido aparece quieto con movimiento reducido.

El verde roca continúa en la barra superior y el fondo del catálogo. La acción demo, el filtro activo y el anillo de foco usan latón. El bloque de verificación tiene una superficie verde más clara. Barlow Condensed en peso 800 identifica los encabezados. Nunito acompaña los controles y el texto, y Lilita One identifica la marca y las portadas que ya la usaban.

Los filtros conservan el orden del catálogo y muestran su selección con fondo sólido. Las portadas mantienen sus propios colores y estilos de rotulación. El enlace al catálogo, los filtros y las tarjetas se pueden recorrer desde el teclado.

La ilustración se generó con ImageGen para este inicio y se recortó para móvil. Las fichas de procedencia acompañan ambos WebP en `public/assets/lobby/`.
