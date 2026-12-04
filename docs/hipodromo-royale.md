# Hipódromo Royale

Carreras virtuales individuales de ocho participantes con apuestas Ganador, Place y Show. Cada apuesta inicia su propia carrera. La referencia aportada orientó la presentación deportiva, los dorsales y la llegada.

## Experiencia

La pista ocupa el espacio disponible, con el programa a la izquierda y el boleto a la derecha. En pantallas estrechas, los botones Caballos y Jugada alternan los paneles. Cada ficha muestra la probabilidad para el tipo de apuesta elegido y seis atributos: velocidad, resistencia, salida, jinete, forma del día y adaptación. El boleto permite cambiar el importe con + y − y muestra la cuota, el retorno y la ganancia potencial. El retorno incluye la apuesta.

Al confirmar, el servidor registra y liquida la ronda antes de la animación. La salida lleva una breve cuenta atrás individual; la carrera se reproduce acelerada y puede omitirse sin cambiar el premio. El movimiento reducido muestra directamente la llegada. Hay resultados, clasificación, historial, verificación y recuperación tras recargar.

La carrera usa sprites 2.5D en PixiJS. Auto alterna salida en tres cuartos, seguimiento lateral, frontal y meta. Lateral, Frontal y Meta también se pueden elegir durante la carrera. La toma frontal usa un atlas propio, escala por distancia y orden de profundidad. En la lateral, el césped y el paisaje se desplazan a velocidades distintas. La foto finish centra la línea y alinea el hocico de cada caballo con el tiempo registrado. PixiJS usa WebGL cuando está disponible y Canvas conserva las mismas cámaras cuando WebGL falla.

## Modelo de probabilidades

El programa sortea una distancia (1.200, 1.600 o 2.000 metros), una pista (seca, húmeda o pesada) y una forma del día entre 65 y 95 para cada caballo. El resto de sus cualidades y preferencias son propias de cada participante y están versionadas.

La adaptación es 100 menos 8 por cada paso de diferencia entre la pista actual y la preferida, menos 4 por cada 400 metros de diferencia con la distancia preferida.

Para 1.200 y 1.600 metros se pondera velocidad 40%, resistencia 16%, salida 12%, jinete 20% y forma 12%. Para 2.000 metros: velocidad 18%, resistencia 38%, salida 12%, jinete 20% y forma 12%. Se añade adaptación menos 100 y se redondea a entero para obtener la valoración.

`peso = max(1, valoración − 20)²`

La probabilidad exacta de victoria es `peso / suma de pesos`. El servidor sortea el ganador sobre esos pesos enteros y después extrae las otras posiciones sin reemplazo. El importe, la cuenta, el saldo y el historial no intervienen en la selección. La animación no decide ni cambia la llegada.

Ganador cubre el primer puesto. Place suma las probabilidades de quedar primero o segundo. Show añade la probabilidad de quedar tercero. El modelo calcula esas probabilidades sumando las secuencias de llegada posibles según los pesos que quedan en cada extracción. Los recibos archivados con el modelo v1 conservan el cálculo y la verificación originales.

`cuota = floor(0,96 / probabilidad × 100) / 100`

El programa firmado fija la cuota. El redondeo deja el retorno teórico de cada elección en el 96% o por debajo. En los 500 programas de la prueba, Ganador registró un retorno teórico mínimo de 95,7855% y una cuota máxima de 17,97.

El dinero se registra como enteros de 1/10.000 de crédito; los pagos se redondean hacia abajo a esa unidad. El formato de pantalla usa dos decimales. La distribución y las cuotas tienen una base matemática explícita, pero esto no constituye certificación independiente.

## Integración y recuperación

- Se añade `hipodromo-royale` al catálogo con motor `race`, conservando las diez matemáticas existentes.
- `GET /api/racing/card` entrega un programa firmado por HMAC con vigencia de cinco minutos, condiciones, cuotas y apuestas permitidas. Cambiar de programa no cobra.
- `POST /api/racing/bet` recibe `{ token, horseId, bet, betType }`. Los valores de `betType` son `win`, `place` y `show`. Si se omite, se usa `win` para admitir las solicitudes anteriores. El servidor valida la sesión, el estado del juego, el caballo, la modalidad, el importe y el saldo, y recalcula las cuotas.
- Un token solo puede liquidarse una vez por jugador. Repetirlo con el mismo caballo, modalidad e importe devuelve el recibo original. Si algún dato cambia, devuelve 409. La consulta de duplicados precede a la caducidad, así que se puede recuperar una ronda liquidada incluso tras reiniciar el servidor.
- El secreto de firma es efímero: al reiniciar vencen los programas no apostados. Los recibos registrados siguen recuperables con su token, porque su identificador se conserva en el libro.
- El cobro y el abono forman un solo asiento `round`. El índice de programas utilizados se reconstruye desde el libro al arrancar.
- Un fallo de red se reintenta con el mismo token. Si ambas respuestas se pierden, el navegador conserva la solicitud y bloquea nuevas apuestas hasta recuperarla al recargar. El saldo se reconcilia con `/api/me`.
- `GET /api/racing/rounds/:id` devuelve el recibo solo a su propietario. Historial y verificación usan también las rutas generales existentes.
- Se archiva la configuración del modelo y se guardan semilla, programa, selección y hash del resultado. El verificador independiente reproduce tanto carreras como tragamonedas.
- El panel de administración presenta clasificación, cuota y tiempo de cada caballo en el detalle de ronda.

## Archivos y validación

Motor: `server/games/racing.js`. API: `server/index.js`. Cliente: `public/racing.html`, `public/css/racing.css`, `public/js/racing.js` y `public/js/race-track.js`.

`node tools/test-racing.mjs` usa Playwright/Microsoft Edge, un servidor en 4319 y un libro temporal. Comprueba 500 programas, suma de probabilidades, cuotas, reproducción determinista, llegada y 30.000 carreras muestreadas frente a las probabilidades publicadas. La tolerancia muestral es 1,2 puntos porcentuales por caballo; la fórmula exacta se comprueba por separado.

La integración cubre autenticación, tipos de apuesta inválidos, firma alterada, cargo único, solicitudes simultáneas, recuperación de respuesta perdida y de recarga, aislamiento entre jugadores, llegada exacta, movimiento reducido, omisión de animación, boletos ganadores y perdedores, detalle de administrador, reconstrucción del índice y auditoría independiente. Los boletos visuales deterministas se interceptan solo en el navegador de pruebas; no hay controles de resultados forzados en producción.

Se inspeccionan 320×568, 390×844, 480×320, 568×320, 768×1024, 844×390, 1366×768 y 1440×1000. Capturas en `output/racing-qa/`. La regresión de Koi se ejecuta con `node tools/test-koi.mjs koi-dorado` en un libro temporal distinto.

`tools/simulate.js` continúa simulando y calibrando únicamente tragamonedas; el hipódromo utiliza sus probabilidades exactas y sus propias pruebas. No se atribuye una PAR de tragamonedas a las carreras.

## Arte y prompts

La pantalla de espera del gabinete Las Vegas muestra la escena de salida en CSS. Al elegir una cámara manual o iniciar una carrera, se muestra la pista animada de PixiJS.

Los WebP `royale-*.webp` de `public/assets/racing/` se generaron con la herramienta integrada `image_gen`. `royale-paddock.webp` contiene la escena de espera. Los otros cuatro archivos contienen un laurel, un caballo de perfil, monedas y una herradura con transparencia. Los marcos, luces y controles de esmalte se dibujan en `public/css/racing-royale.css`.

Prompt de la escena de espera, con la referencia visual aportada:

> Generate a single wide 16:9 production background plate for the waiting screen of Hipódromo Royale, an original Las Vegas horse-racing cabinet. Use the attached screenshot as visual reference for the central scenic image only. Cinematic photoreal premium game art, rich saturated emerald turf, handsome dense verdant trees and distant mountain ridges under afternoon blue sky and scattered white clouds, modest elegant green and cream grandstand on the right. The focus in the center is one row of eight thoroughbred race horses and jockeys in different jewel-toned silks standing behind open-sided white rails at the starting line, close three-quarter side view, gates recede diagonally towards the right. In the lower foreground a white rail recedes to the right, brilliant afternoon sun and realistic cast shadows. Keep all the main subjects in the middle 62% width, with room at both sides for overlays and extra scenery. Strong dimensional depth, clean detailed stallion silhouettes, premium racehorse photography. Absolutely no interface, no buttons, no text, no borders, no watermark. Fill the entire image with the racetrack itself.

Prompt de los ornamentos:

> Production game UI ornament sprite sheet on a genuinely transparent backdrop, four isolated metallic gold embossed jewelry icons in a single horizontal row with huge uniform spacing. Equal cells each occupy one quarter of the sheet width and the icons are centered in each cell. Exact left-to-right contents: (1) a symmetrical open laurel wreath with nothing inside and the opening at the top, (2) elegant thoroughbred chess-knight horse head in profile facing right, (3) a small stack of shiny gold casino coins next to two fallen coins, (4) a single horseshoe horseshoe open at the top, with five small nail holes, flanked by two small laurel arms. Polished warm yellow gold, deep amber bronze relief, precise bright edge speculars, sharp smooth silhouette, Las Vegas classic luxury arcade cabinet ornament aesthetic, all assets legible at 45px. No words, no letters, no numbers, no signs, no visible rectangle or backdrop, no central glow plate, no cast shadow outside the edges. Wide ratio. Leave clear space around every object so they can be cropped and used independently.

Herramienta integrada `image_gen`, sin CLI ni API externa. Los originales se copiaron al proyecto:

- `public/assets/racing/grounds.png`: entorno de hipódromo al atardecer.
- `public/assets/racing/gallop.png`: atlas transparente de ocho poses, cuatro columnas por dos filas.

Prompt del entorno:

> Use case: stylized-concept. Production environment for original virtual horse racing game Hipódromo Royale, wide landscape 1536x1024. Premium cinematic realistic 3D sports game environment, elegant modern racecourse grandstand in the far upper background, slender floodlight poles, hazy distant mountains, warm late afternoon sunlight, freshly mown emerald green turf filling the central and lower seventy percent. View looking slightly downward across the infield from a raised camera. Central and lower area deliberately calm uninterrupted grass, to overlay a programmatically drawn oval dirt racetrack and animated horses. Subtle beige rail fence only at far background. Deep evergreen, warm cream and soft brass palette, refined sports broadcast atmosphere. No horses, people in foreground, no text, logos, numbers, interface or watermarks. Original environment, not copying any provider.

Prompt del atlas (transparente):

> Use case: stylized-concept. Production transparent sprite animation sheet for an original premium horse racing game. EXACTLY EIGHT poses of THE SAME athletic bay thoroughbred racehorse with black mane and tail, carrying THE SAME adult jockey in ivory racing silks and a deep green helmet, saddle and reins. Every pose faces strictly RIGHT in clean full side profile, no camera angle changes. EXACT FOUR COLUMNS by TWO ROWS regular equal cells across a landscape1536x1024 canvas. Each full horse-and-jockey silhouette centered in its cell, identical scale, entirely within the middle76percent of cell width and height with generous genuinely transparent padding; no overlap or clipped legs. Sequential smooth gallop cycle in reading order: gathered suspension, forelegs reaching, leading foreleg contact, body passing foreleg, hindlegs coming under, hindleg push, extended suspension, legs gathering. Anatomically credible thoroughbred and jockey, consistent body proportions, tactile polished realistic3D sports game render, warm upper-left lighting, crisp silhouette. NO ground plane, cast shadows, text, labels, numbers, frames, background color, checkerboard, logo or watermark. Real alpha transparency. Eight separate full horse and rider silhouettes only.

## Revisión visual tras la referencia en vídeo

Se inspeccionaron doce momentos de `public/video/dashing_derby___product_video (1080p).mp4`, de 94 segundos, para estudiar encuadres de salida, seguimiento y llegada. El vídeo permanece como referencia local y no se utiliza en la carrera ni se recorta para simular premios.

La versión histórica en Three.js está en `public/js/race-track-3d.js` y se utiliza en el [comparador de desarrollo](../public/prototype/README.md). La carrera del gabinete dura 22 segundos y admite movimiento reducido y omisión.

El resultado incluye **Ver repetición**, que vuelve a presentar el recibo existente sin enviar otra apuesta ni modificar el saldo. La prueba de integración confirma que el historial no crece al repetir una carrera.

`node tools/test-racing-visual.mjs` comprueba los ocho corredores, los planos automáticos y manuales, el cruce de la línea, el orden final, el ancho móvil y la alternativa Canvas. Usa datos temporales. Las capturas del visor actual se guardan en `output/racing-2d/`.

El caballo animado es **Horse de Quaternius (CC0 1.0)**. Three.js r180 y sus cargadores se alojan localmente bajo MIT. Fuentes, atribuciones y licencia en `public/assets/racing/THIRD-PARTY-NOTICES.md` y `public/vendor/three/LICENSE`. Los jinetes, mantillas, gradas y vallado se construyen en código.

Prompt del paisaje original de fondo:

> Use case: photorealistic-natural. Original production distant environment plate for a realistic horse racing videogame. Wide landscape 1536x1024. A continuous panoramic treeline of mature lush green oak, chestnut and cypress trees, softly rolling verdant hills in the far distance, gentle clear pale blue sky with fine wisps of cloud above. Lower third is a calm continuous strip of green grass at the base of the woodland, no foreground objects. Natural mid-afternoon sunshine from upper left, photographic realistic foliage and atmospheric depth, restrained natural greens, detailed but no visual clutter. View from eye level of someone standing on a racecourse grass infield. No horses, people, buildings, fences, track, text, logos, interface or watermarks. This image will be placed behind a separately rendered 3D stadium and racecourse. No dramatic sunsets, no cartoon or painted look.

### Materiales y paisaje de la versión 3D de comparación

`public/js/race-scenery.js` monta el terreno con líneas de corte, el horizonte, el seto y las tribunas. La malla del caballo añade vértices con pesos interpolados del esqueleto para suavizar la silueta durante el galope. El mapa de pelo se proyecta en la pose de referencia para que siga la animación. Las cuatro texturas se generaron con la herramienta integrada ImageGen.

- `public/assets/racing/royale-horizon.webp`

  > Create one wide 3:1 photoreal environment backdrop texture for the existing 3D horse race, matching the daylight and scenery of the second reference (the photo-real paddock). A continuous dense forest treeline with richly detailed deciduous broadleaf trees, some tall dark slender cypress, behind them rolling distant blue-green mountains. Bright natural mid-afternoon sky with scattered realistic white clouds, occupies top 48% of image; put mountain silhouettes near the horizontal middle and edge of dark forest right at the bottom. Eye-level horizontal panorama, consistent height of skyline across width, long lens, deeply layered photographic detail, natural lush green with warm sunlight, no foreground, no racetrack, no rails, no stands, no horses or people, no text. Bottom edge shows forest all the way across, no field and no empty gaps. Lateral edges are visually similar so this texture can repeat mirrored around a real-time game scene.

- `public/assets/racing/royale-turf.webp`

  > Square game texture, photoreal seamless repeating base color albedo of short, very fine densely mown racecourse turf, straight orthographic top-down. A uniform healthy warm olive-green closely mown grass carpet with tightly packed very small fine blades, subtle olive and green fibers, occasional tiny straw-colored fragments. The full image depicts approximately four meters by four meters of turf, no large individual blade, no shadow, no directional illumination, no stripes, no horizon, no borders, no dirt patches, no objects, no vignette, no perspective, no text. Even diffuse light. Between the color of natural summer green grass and olive. Designed to repeat unobtrusively on an in-game racetrack.

- `public/assets/racing/royale-hedge.webp`

  > A run of neatly trimmed ornamental green hedge for a photoreal 3D Royal Park horse-racing track, a wide horizontal game billboard cutout on a truly transparent background, side elevation viewed near eye level, width to height about 7:1. Dense leaf texture in rich dark emerald and medium sunlit natural greens, mostly level but naturally irregular rounded foliage top, some subtle branches at base. The bottom is flat along the ground. Continue foliage to the left and right edges of the strip so its ends can overlap; leave transparent space above, below and around it. Natural summer afternoon daylight, convincing photographic foliage. One hedge strip, no background, no ground/grass plane, no flowers, no fence, no vignette, no text, no cast shadow.

- `public/assets/racing/royale-coat.webp`

  > A neutral grayscale seamless equine coat PBR base color detail texture, orthographic extreme close material sample for a thoroughbred horse game model. Extremely short tightly laid summer horse hair, subtle tiny parallel keratin strands gently flowing horizontally left to right, uniformly medium silver gray, subdued fine mottling. It reads as fine sleek short hair on living hide, not thick fur, carpet, stripes or scratches. Even soft flat diffuse lighting with no shadow or bright highlights, no horse body shape or features, no objects, no vignette, no text. Square seamless tile. Asset meant to tint to chestnut, bay, black or gray.

### Arte de la carrera 2.5D

La cuenta atrás muestra ocho caballos detenidos en los cajones. Al terminar, las dos hojas de cada puerta giran desde sus bisagras y los caballos se desplazan hacia la derecha desde sus puestos. La toma de salida mantiene la cámara fija. Con movimiento reducido se muestra directamente la llegada.

Los archivos `starting-stall.webp` y `gallop-ready.webp` se generaron con ImageGen. El cajón usa una estructura de metal marfil y barras verdes, sin hojas integradas. El atlas de espera deriva de un caballo y jinete en tres cuartos, quietos y con las cuatro patas apoyadas, recoloreado para los ocho dorsales.

`public/assets/racing/sprites/` contiene los atlas de ocho poses por dorsal `gallop-side.webp`, `gallop-front.webp` y `gallop-start.webp`, las placas `meta.webp`, `straight.webp` y `start.webp`, y las dos capas laterales `tracking.webp` y `tracking-turf.webp`. El atlas lateral y el paisaje de meta proceden del [prototipo](../public/prototype/README.md). Los demás recursos se generaron con ImageGen.

Base de los prompts de los atlas frontal y de salida:

> Photoreal game animation atlas for Hipódromo Royale, same richly realistic equine and racing cover aesthetic. Exactly FOUR columns and TWO rows, eight cells, all horses and rider pairs have two legs visible on each side where in pose, full silhouette isolated on true transparent RGBA, no ground, no objects, no shadows, no text. Eight poses of THE SAME bay thoroughbred and adult jockey with vivid solid scarlet red helmet and red silk, a narrow white sleeve stripe, white breeches, black boots, same anatomy, proportions and camera. Full body including all hooves, equal consistent framing and size, keep each pair separated inside its own cell with generous margins. Consistent key light from upper left, realistic glossy warm horse coat and racing tack. In reading order progressive pose cycle of horse galloping.

Encuadre frontal:

> View in STRICT frontal elevation looking straight into the camera, horse moving TOWARD viewer. Symmetric shoulders and body, forelegs alternating reaching and tucking, jockey leans low, see chest and head square-on. The head and center of the chest stay at center of every cell.

Encuadre de salida:

> View in oblique three-quarter front angle, horse moving forward AND to the RIGHT of frame at 45 degrees, showing its right-facing profile and chest. See the head and shoulders closer than the rump, body and tail recede toward left. Keep the direction and perspective the same in all eight cells.

Placa frontal:

> Photoreal game background of Royal Park thoroughbred racecourse, 16:9 landscape, front-facing race camera centered down a long straight grass racetrack from about five meters above ground. Rich manicured green turf, subtle elongated mower stripes converging into the distance at center, white safety rails on extreme left and right converging toward vanishing point at 45% image height, open empty interior from front to back. Old emerald-roofed spectator pavilion only in far-right midground, trees, hills and bright blue sky with soft clouds. The lower 55% of picture is empty turf. Natural sunny daylight and deep green edges. No horses, people, vehicles, steeplechase hurdles, markers, text, interface or watermark.

Placa de salida:

> Wide 16:9 photographic game backdrop of empty Royal Park turf racetrack from an oblique front/side three-quarter camera for the start of a luxury horse racing game. Mid-afternoon clear warm sun. View diagonally down the straight track, grassy foreground and middle completely empty for composited runners, left-to-right motion, white ornamental safety rails thin and in the background, no foreground objects. Behind track upper third: small well-crafted royal cream grandstand with emerald roof on the right, tall landscape trees, rolling mountains, light blue sky with clouds. Visible short turf ground texture, dramatic diagonal mowing bands recession, elegant premium natural palette matching a lush racecourse. No horses, no people, no car, no foreground stalls or obstructions, no signage, no text, no UI.

Panorama lateral:

> Ultra-wide 3:1 continuous horizontal panorama meant to scroll during the SIDE angle of a premium photoreal horse-racing videogame at Royal Park. Early afternoon bright natural blue sky with white clouds, grand rolling blue-green mountains and a lush midground treeline, classic cream white railing and clipped dark green hedge across entire image at 39% image height. Below that is uninterrupted grass racecourse with finely mown turf bands. Front-facing SIDE-ON view across track, exact level camera, all rails parallel and horizontal with little perspective distortion. Detailed and believable mature trees and photographic grass. Upper 35% sky, mountains and trees, the lower 59% is grass for compositing animated horses. Left and right edges should have similar tones, tree densities, repeating visual continuity. No horses, people, buildings, cameras, logos, finish line, words or interface.
