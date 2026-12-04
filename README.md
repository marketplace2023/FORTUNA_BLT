# VLT Royale — sala de juegos VLT auditables

Sitio con 50 tragamonedas originales, una ruleta europea, FortunaZoo y un hipódromo virtual de carreras individuales, servidor de resultados auditable y panel de administración. Requiere Node 20.19+ (rama 20) o 22.12+.

## Desarrollo y producción

```bash
npm ci
npm run dev          # http://localhost:3000 · panel en /admin
```

Al guardar, Vite aplica los cambios de CSS sin recargar la página y recarga automáticamente los cambios de HTML y JavaScript. Los cambios del backend reinician Node. El panel, la demo y la vinculación de las terminales conservan el acceso si el servidor vuelve a usar el mismo `DATA_DIR`. Los accesos se guardan en `sessions.json` con hashes de los tokens y caducan a las 4 horas (panel), 12 horas (demo) o 30 días (terminal).

Las sesiones creadas antes de incorporar este archivo requieren volver a entrar una vez. Usa un `DATA_DIR` persistente por instancia de Node, tanto en desarrollo como al desplegar.

```bash
npm ci --include=dev
npm run build        # compila el frontend en dist/
npm start            # sirve la compilación y las API en el mismo puerto
```

Con `dist/` compilado, el servidor de producción se ejecuta sin instalar dependencias de npm. Vuelve a compilar cuando cambie el frontend.

En el primer arranque se crea el usuario `admin` con una contraseña aleatoria. Se muestra en consola y se guarda en `data/admin-credentials.txt`. Cámbiala desde **Configuración** y borra ese archivo. También puedes fijarla con `ADMIN_PASSWORD=...` antes del primer arranque.

Variables de entorno: `PORT`, `DATA_DIR` (por defecto `./data`), `SITE_NAME`, `ADMIN_PASSWORD`.

## Botones del gabinete

Configura el controlador USB como teclado. Asigna **Tab** a Siguiente, **Enter** a Confirmar y **Esc** a Volver. **Shift + Tab** recorre los controles en sentido inverso. Para desbloquear la terminal con un PIN, el jugador necesita las teclas numéricas.

- En el lobby, las **flechas** recorren las tarjetas y **Enter** (o **Espacio**) abre el juego. **←/→** pasan a la página vecina al llegar al extremo. **Página arriba/abajo** cambia de página directamente.
- En las tragamonedas PixiJS, **←/→** cambian la apuesta y **↑/↓** recorren los botones. **Enter** o **Espacio** activan el botón enfocado. Sin un botón enfocado, giran, continúan cuando el juego ofrece esa opción o paran el juego automático. **M** abre Ajustes.
- En los menús de las tragamonedas, las **flechas** recorren las opciones y **Esc** cierra el menú. Desde el juego, **Esc** vuelve al lobby.

## Agencia y terminales

1. Registra una **agencia** en `/admin`. En **Terminales**, crea una máquina con un nombre único en la agencia, como **VLT-01**, y una contraseña propia.
2. En la máquina, entra en `/terminal` con el usuario de la agencia, el nombre y la contraseña de esa terminal. Usa un navegador o perfil distinto al de la agencia.
3. En **Finanzas**, agrega una cuenta receptora por moneda y define los tipos de pago que acepta, como Pago móvil, Transferencia, Punto de venta o Zelle.
4. Cuando recibas el pago, abre una sesión en la terminal elegida y selecciona la cuenta, el tipo de pago y el importe recibido. Puedes anotar una referencia. Para pagos en dólares, introduce la tasa en bolívares por dólar. El importe convertido se redondea al céntimo y cada bolívar equivale a un crédito. Confirma el cobro y entrega al jugador el PIN de cuatro dígitos.
5. El jugador desbloquea la máquina con el PIN y elige un juego. Al terminar, vuelve al catálogo y pulsa **Retirar saldo**, incluso si se quedó sin créditos.
6. Si queda saldo, la terminal muestra un **ticket de saldo** con el importe, la agencia, la referencia y un código de seis caracteres. El jugador puede tomarle una foto o pulsar **Imprimir ticket** y seleccionar la impresora configurada en el navegador. El ticket se oculta al pulsar **Listo** o al pasar tres minutos. El formato está diseñado para papel de 58 mm. Los tickets anteriores siguen aceptando su código original.
7. Para seguir jugando, el jugador elige **Usar ticket de saldo** en una terminal libre de la misma agencia e introduce la referencia y el código. Se restaura el saldo y se conserva el historial de la sesión. Para cobrar, presenta el ticket en la agencia. En **Retiros pendientes**, el cajero busca por referencia, valida el código y entrega el efectivo cuando el sistema confirma el retiro. Cada ticket solo se puede liquidar o convertir en saldo una vez.

**Finanzas** muestra los cobros de recargas por cuenta y su historial. Al editar o desactivar una cuenta se conservan los datos con los que se registraron sus cobros.

**Reportes** ofrece **Hoy**, **Esta semana**, **Semana pasada**, **Últimos 7 días**, **Este mes** y **Rango personalizado** según la hora de Venezuela. La semana comienza el lunes. Los últimos 7 días incluyen hoy y los seis días anteriores. En el rango personalizado se eligen las fechas Desde y Hasta, ambas inclusive. Cada agencia consulta sus propios movimientos y el propietario ve el total consolidado de todas las agencias.

- **Dinero movido** suma los cobros de recargas y los retiros pagados a jugadores. El **balance del período** resta esos retiros de los cobros. Los cobros en USD conservan su importe original y se consolidan en bolívares a la tasa usada en cada recarga. Las recargas antiguas sin moneda registrada se toman por su importe original en bolívares.
- **Resultado de juego** muestra las apuestas y premios acreditados en rondas reales. El resultado bruto (GGR) es lo apostado menos los premios acreditados.
- **Saldo por liquidar** incluye el saldo de las sesiones y los retiros pendientes al final de la última fecha consultada. El retiro se registra como pagado en la fecha en que se entrega el dinero.

### Usuarios y turnos de caja

1. Entra al panel con la cuenta de la agencia. Desde **Usuarios → Agregar cajero**, crea una cuenta personal por cajero. Los cajeros usan sus propias credenciales para entrar en `/admin` y operar las terminales y su caja.
2. En **Caja → Agregar caja**, registra un cajón físico. Al registrar la primera caja, la agencia empieza a exigir un turno abierto para cobrar recargas y pagar retiros. Puedes tener varias cajas, cada una con un turno abierto y un responsable a la vez.
3. En **Finanzas**, agrega el tipo de pago **Efectivo** a las cuentas receptoras que admitan cobros en efectivo. El arqueo mantiene bolívares y dólares por separado. Los demás cobros se muestran por medio de pago en el detalle del turno. Los tickets se pagan en efectivo en bolívares, al céntimo.
4. Al abrir el turno, cuenta el fondo inicial por moneda. Si el cierre anterior dejó un fondo registrado, el sistema lo compara con el conteo y conserva la diferencia de apertura. Usa **Registrar movimiento** para entradas o salidas manuales y **Entregar efectivo** para registrar retiros a caja fuerte o tesorería con su destino.
5. En **Cerrar turno**, introduce el total contado o calcúlalo por denominaciones. Al guardar, el sistema pausa los movimientos y muestra el saldo esperado. Explica cualquier diferencia y confirma cuánto queda en el cajón. Si dejas los dos campos de fondo en blanco, se conserva todo el efectivo contado. Si retiras efectivo, indica su destino.
6. En **Tolerancia de arqueo**, la administración puede fijar el límite por moneda para los cierres de cajeros. Cuando el descuadre supera el límite, el turno queda pendiente de aprobación. La administración puede aprobarlo o devolverlo para recuento. También puede autorizar un recuento si el cajero registró el conteo y aún no confirmó el cierre.
7. En **Cierres**, filtra por fechas, caja y usuario, exporta el resultado a CSV o entra a un cierre para imprimir su resumen. El detalle conserva el relevo de fondos, las entregas y los asientos internos.
8. Desde **Caja → Resumen diario**, la administración puede confirmar cuánto efectivo recibió y cotejar uno o varios depósitos con los movimientos del banco. Marca el último depósito como final y justifica cualquier diferencia. El resumen muestra los faltantes y sobrantes del día consultado y los pendientes actuales de caja, banco y retiros de tickets.
9. En **Conciliación electrónica**, compara el importe de las recargas registradas con el importe acreditado del extracto por fecha, cuenta, moneda y medio de pago. Registra el importe neto, las comisiones y la referencia del extracto. Si llegan más recargas para un grupo ya revisado, el sistema vuelve a marcarlo para revisión.

Al cerrar el turno, las sesiones de juego pueden continuar y los tickets pendientes se pueden pagar en el turno siguiente. Si un cajero deja un turno abierto, la administración de su agencia puede cerrarlo desde el detalle de la caja, registrando el conteo. Los cobros anteriores a la activación de Caja se conservan en Finanzas.

Una terminal admite una sesión activa o en espera de PIN a la vez. Puede recibir una nueva sesión mientras hay tickets pendientes. Los retiros pendientes se conservan al reiniciar el servidor. La máquina sigue vinculada y el jugador vuelve a desbloquear la sesión con su PIN original o, si la reanudó, con el ticket que usó en esa terminal. La agencia puede renovar el PIN antes de que se use o cerrar una sesión desde el panel.

Las terminales anteriores conservan su nombre. Si faltaba, se genera uno a partir de su número anterior, como **Terminal 5**. Si había nombres repetidos en la misma agencia, se distinguen con un sufijo que aparece en el panel.

El lobby público conserva el modo demo con créditos sin valor monetario.

## Tragamonedas originales

| Juego | Mecánica | RTP (PAR, 5M giros) | Volatilidad |
|---|---|---|---|
| Koi Dorado | 5×3, 5 líneas, respin con bloqueo, pantalla llena x10 | 97,27 % ± 1,57 | Muy alta |
| Panda Zen | 5×3, 5 líneas, respin con bloqueo, pantalla llena x10 | 95,31 % ± 1,31 | Muy alta |
| Frutas Neón | 4×3, 5 líneas, rodillos salvajes aleatorios | 96,42 % ± 1,30 | Muy alta |
| Dragón de Jade | 5×4, 1.024 ways, cascadas x1→x5 / FS x2→x10 | 96,70 % ± 0,31 | Media |
| Templo del Jaguar | 6×5, 15.625 ways, cascadas +1 hasta x10 / FS hasta x20 | 96,26 % ± 0,55 | Media |
| Océano de Perlas | 5×5, 3.125 ways, cascadas Fibonacci / FS hasta x34 | 96,47 % ± 0,44 | Media |
| Noche de Catrinas | 6×4, 4.096 ways, multiplicador que se duplica / FS hasta x64 | 96,12 % ± 0,68 | Alta |
| Samurái del Viento | 5×3, 243 ways, cascadas x1→x3 / FS x3→x12 | 96,61 % ± 0,39 | Media |
| Faraón Dorado | 6×5, paga en cualquier lugar (8+), multiplicadores | 96,43 % ± 0,72 | Alta |
| Fiesta Dulce | 6×5, paga en cualquier lugar (8+), multiplicadores en FS | 95,80 % ± 1,19 | Alta |

Temas, símbolos, tablas de pago y tiras son originales. Las mecánicas (cascadas, ways, respin, pago en cualquier lugar) son genéricas del género.

## Expansiones de tragamonedas

La primera expansión incluye 8 juegos de 4×3 con respins o rodillos comodín, 12 con ways y cascadas, y 10 con pago en cualquier posición. La segunda incorpora 10 tragamonedas de [juegos de azar](server/games/chance-slots.js) con dados, póquer, blackjack, bingo, lotería ilustrada, raspa y gana, pachinko, cara o cruz, keno y bacará. El lobby muestra el RTP medido en la [hoja PAR](par/) de cada juego.

Cada tragamonedas centra los rodillos en un gabinete arcade con los medidores y controles debajo. La portada de cada juego está en `public/assets/expansion/<id>.webp` y las figuras de los rodillos y la tabla de pagos están en `public/assets/expansion/<id>/<símbolo>.webp`.

`node tools/test-slot-expansion.mjs` comprueba los 40 juegos de expansión en el lobby, valida el arte y la disposición de cada máquina y verifica un giro demo por juego a partir de la semilla guardada. También prueba las diez mecánicas de la segunda expansión. Requiere Playwright y Microsoft Edge.

## Ruleta del Eclipse

**Ruleta del Eclipse** se juega en `/play/ruleta-eclipse`. Tiene rueda de un cero, apuestas internas, externas y de vecindad. Tres números distintos reciben un multiplicador por giro, aplicable solo a los plenos. El RTP exacto de cada apuesta es `36/37` (97,2973 %).

## FortunaZoo

`/play/fortunazoo`: ruleta individual de 40 animales. Permite colocar fichas en varios animales; el ganador devuelve ×38,40 sobre su apuesta, incluida la cantidad apostada. Todos tienen la misma probabilidad (2,5%) y el retorno teórico es 96% antes del redondeo de unidades. Incluye arte original, historial, verificación, repetición y protección contra cargos duplicados.

Pruebas: `node tools/test-zoo.mjs`. [Reglas, modelo y prompts](docs/fortunazoo.md).

## Hipódromo Royale

`http://localhost:3000/play/hipodromo-royale`: ocho caballos, apuestas Ganador, Place y Show y una carrera individual por apuesta. Velocidad, resistencia, salida, jinete, forma y adaptación a la pista determinan las probabilidades. Las cuotas fijas corresponden a un retorno teórico de hasta el 96% por redondeo. El hipódromo emplea su propio modelo de probabilidades.

Incluye pista 3D con cámaras de retransmisión (Canvas alternativo en dispositivos sin WebGL), boleto con retorno total y beneficio neto, historial, auditoría y protección contra cargos duplicados. [Modelo, API y arte](docs/hipodromo-royale.md).

Pruebas: `node tools/test-racing.mjs` (requiere Playwright y Microsoft Edge; instalar herramienta con `npm install --no-save --package-lock=false playwright`). Usa un libro temporal y no modifica saldos locales.

## Recta Final

`/play/recta-final` ofrece rondas compartidas con cierres cada 100 segundos. Puedes colocar o retirar fichas para la próxima ronda mientras se reproduce la anterior. La diagonal del tablero paga al ganador. Fuera de la diagonal, la fila indica el primero y la columna el segundo en orden exacto. El servidor reserva el total del boleto y lo liquida al cierre, incluso si el jugador recarga o cierra la página. La carrera se elige de forma uniforme entre 93 grabaciones. El gabinete permite ocultar el video, consultar las llegadas y revisar las fichas de rondas previas.

La cuota bruta incluye la ficha y usa la frecuencia de cada resultado. Los bonos duplican el pago bruto en el 4% de las rondas y lo triplican en el 1%. La cuota base incorpora ambas probabilidades para mantener un retorno teórico de hasta el 96%.

Los MP4 se guardan en `public/video/recta-final/` y se copian a `dist/video/recta-final/` durante la compilación. En una instalación nueva, copia esa carpeta o genera los MP4 desde la carpeta original con FFmpeg antes de compilar:

```bash
node tools/import-recta-final.mjs "ruta/a/4000"
npm run build
```

La importación empareja `NN-4.MPG`, `NN.BMP` y `NN.json` por número. Usa el conjunto numerado del 01 al 93. El AVI y los archivos `63orig` corresponden a una variante de la carrera 63.

Prueba con la compilación de producción: `node tools/test-recta-final.mjs` (Playwright y Microsoft Edge).

## Por qué es auditable

1. **RNG en el servidor.** Cada ronda usa una semilla nueva de 256 bits del CSPRNG del sistema. La secuencia sale de un HMAC-SHA256 en modo contador (`server/rng.js`) con muestreo por rechazo, sin sesgo de módulo. El navegador solo anima el resultado.
2. **Resultado determinista.** `juego.play(new Drbg(semilla))` siempre produce el mismo resultado, así que cualquier ronda se puede reproducir.
3. **RTP fijo.** El resultado no depende del jugador, del historial ni de la caja del día. El panel **no** permite cambiar el RTP ni sustituir resultados.
4. **Versión de la matemática.** Tiras, pagos, funciones y límites forman `math`. Su SHA-256 (`configHash`) se guarda en cada ronda. Cada versión queda archivada en `data/state.json`, de modo que las rondas antiguas se reproducen aunque se recalibre.
5. **Libro mayor encadenado** (`data/ledger.jsonl`). Rondas, abonos y retiros, altas y acciones de administración son asientos solo-anexar, cada uno con el hash del anterior. Saldos y contadores no se guardan aparte: se reconstruyen desde el libro al arrancar.
6. **Verificación independiente:**
   ```bash
   npm run verify   # cadena de hashes + reproducción de TODAS las rondas + saldos
   ```
   El jugador puede verificar sus jugadas desde el historial del juego, y el administrador desde **Auditoría** o desde el detalle de cada ronda.

## Matemática: simulación y calibración

```bash
npm run sim                              # hojas PAR (1M giros por juego) → par/*.json
npm run sim -- --spins 10000000          # más precisión
npm run sim -- --game dragon-jade
npm run sim -- --game ruleta-eclipse  # PAR exacta por tipo de apuesta
npm run calibrate -- --spins 5000000     # ajusta la escala de pagos al RTP objetivo
```

En las tragamonedas, la calibración escala la tabla de pagos y redondea a 3 cifras significativas. La escala queda en `server/games/calibration.json`, y la PAR final se mide con otra secuencia de semillas, con su intervalo de confianza del 95 %. Calibrar cambia `configHash`: es una versión nueva. El panel calcula la PAR de cada ruleta directamente a partir de su configuración.

## Estructura

```
server/
  index.js            servidor HTTP, API pública y de administración
  rng.js              HMAC-DRBG
  ledger.js           libro mayor con cadena de hash
  store.js            estado + saldos/contadores derivados del libro
  engine/             motores: lines, ways, anywhere y roulette
  games/catalog.js    catálogo de juegos (temas, pagos y reglas)
  games/index.js      construcción de tiras, calibración, hash de versión
tools/
  simulate.js         simulador PAR / calibración (multihilo)
  verify-ledger.js    verificación independiente del libro
public/
  index.html          lobby
  play.html           cliente de juego (vertical, móvil)
  admin/              panel de administración
par/                  hojas PAR generadas
data/                 estado y libro mayor (no versionar)
docs/                 documentación de la API de codejackpot (referencia)
```

## Añadir un juego

1. Añade una entrada en `server/games/catalog.js` con un motor existente (`lines`, `ways`, `anywhere`).
2. `npm run calibrate -- --game <id> --spins 5000000`
3. Reinicia el servidor. El juego aparece en el lobby y en el panel.

Para añadir una ruleta europea, registra una entrada con `engine: 'roulette'`, un `id` propio, tema y portada. Usa `EUROPEAN_WHEEL` y `EUROPEAN_PAYOUTS` para la mesa clásica, o declara tus pagos brutos y un `boost` con la cantidad de números y los pesos por multiplicador. El cliente compartido de `/play/<id>` toma la rueda, las apuestas, los límites y el arte de la entrada del catálogo.

Para girar vía API, envía `{ gameId, requestId, bets: [{ id, amount }] }` a `POST /api/spin`. Los identificadores de apuesta salen de `GET /api/games/<id>`, en `roulette.bets`. Envía un importe en créditos por posición y conserva el mismo `requestId` y las mismas apuestas al reintentar. El servidor valida la apuesta mínima y el saldo disponible. Las fichas son denominaciones y se pueden acumular. El asiento guarda apuestas en unidades enteras, resultado y semilla para su reproducción.

`node --test tools/test-roulette.mjs` comprueba pagos, reutilización del motor, idempotencia y auditoría con un libro temporal.

## Lo que falta para una certificación real (GLI-11 / GLI-19)

- Hoja PAR **exacta** por enumeración completa (ahora es por simulación con IC) y pruebas estadísticas del RNG (p. ej. Diehard o NIST SP 800-22) hechas por el laboratorio.
- Almacenamiento con integridad física (base de datos con WAL y réplica, firma del libro con clave HSM o anclaje periódico de la cabeza de la cadena).
- Recuperación ante cortes a mitad de ronda: ahora la ronda se decide y registra de forma atómica antes de la animación.
- Control de versiones firmado del software y de `configHash` aprobado por el regulador.
- Integración con el monedero del operador. El contrato de codejackpot (`Cash/Get` y `Cash/TransferInOut` con HMAC-SHA256) está en `docs/codejackpot-api.md` y se puede implementar como adaptador en lugar del saldo interno.
