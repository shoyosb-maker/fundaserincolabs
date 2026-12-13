# Constructor Fundaserinco — topología, rig y animaciones

Modelo de Tripo (`constructor fundaserinco.glb`) preparado en **Blender 5.3** para animarse: malla limpia, esqueleto de **30 huesos** (22 del cuerpo + 8 de los dedos), tres clips (`Idle`, `Caminar`, `Saludar`) y el logo de Fundaserinco en la espalda del chaleco y en el bolsillo cargo delantero.

## Entregables

| Archivo | Qué es |
| --- | --- |
| `constructor fundaserinco animado.glb` | GLB final para web/juego: 21 765 vértices, 36 172 triángulos, 30 huesos, 3 animaciones y 2 logos, 4,7 MB |
| `constructor fundaserinco rig.blend` | Escena editable en Blender 5.3, con el rig, los pesos, las tres acciones y los logos |
| `assets/logo fundaserinco.png` | Logo con fondo transparente |
| `assets/logo fundaserinco borde.png` | Logo con borde blanco, usado sobre el chaleco amarillo |
| `.work/constructor_rig_sin_dedos.blend` | Rig base de 22 huesos del que parte el script de dedos |
| `.work/constructor_rig.blend` | Rig sobre la malla completa (sin decimar), 32 962 vértices |
| `.work/constructor_anim.blend` | Rig completo + animaciones |
| `.work/constructor_final_con_logo.blend` | Copia del `.blend` final exportado, con texturas reducidas |
| `.work/logo_*.png`, `.work/import_*.png` | Renders de control del logo y de la reimportación del GLB |

El GLB original no se modificó.

## Modelo de partida

- 32 962 vértices / 58 344 triángulos, una sola malla y un material.
- 3 texturas de 4096 px (base color, normal y roughness/metallic).
- 126 islas conectadas (ropa, botas, casco, detalles) y 7 328 aristas de borde.
- Altura 1,0 m, frente hacia **-Y**, pose de reposo en **A** (brazos hacia abajo y afuera).

## Topología

- Se eliminaron vértices sueltos, caras degeneradas y duplicados; se recalcularon las normales hacia afuera y se sombreó suave.
- No se cambió el mapa UV ni el material: la textura original se conserva.
- El modelo de Tripo tiene UVs por isla y piezas separadas; una retopología global en quads obligaría a remapear o hornear las texturas. Por eso se conserva la topología original, que con los pesos suaves deforma sin pinzamientos.
- En la exportación se aplica **Decimate 0.62** para dejar 36 172 triángulos, tamaño apto para web.
- Validación de deformación (estiramiento máximo de una arista): caminar ≈ 5 mm, saludo ≈ 15 mm, idle ≈ 3,5 mm sobre una figura de 1 m.

## Esqueleto (30 huesos)

```
root
└─ hips
   ├─ spine ─ chest ─ neck ─ head
   │           ├─ shoulder.R ─ upper_arm.R ─ forearm.R ─ hand.R
   │           │                                   ├─ index.R
   │           │                                   ├─ middle.R
   │           │                                   ├─ ring.R
   │           │                                   └─ thumb.R
   │           └─ shoulder.L ─ upper_arm.L ─ forearm.L ─ hand.L
   │                                               ├─ index.L
   │                                               ├─ middle.L
   │                                               ├─ ring.L
   │                                               └─ thumb.L
   ├─ thigh.R ─ shin.R ─ foot.R ─ toe.R
   └─ thigh.L ─ shin.L ─ foot.L ─ toe.L
```

- Articulaciones medidas sobre la malla: hombro `(±0,119 · 0,045 · 0,645)`, codo `(±0,232 · 0,001 · 0,501)`, muñeca `(±0,293 · -0,029 · 0,423)`.
- Cadera `(±0,057 · 0,020 · 0,400)`, rodilla `(±0,080 · 0,012 · 0,245)`, tobillo `(±0,105 · -0,005 · 0,075)`.
- `shoulder` y `root` son bones de apoyo: `shoulder` no tiene pesos (sirve de padre del brazo) y `root` mueve todo el personaje.

### Dedos (8 huesos)

- `40-huesos-dedos.py` detecta las islas de los dedos, calcula su eje con PCA y crea **un hueso por dedo**: `index`, `middle`, `ring` y `thumb` en cada mano.
- La malla de Tripo trae los dedos como conchas separadas; una segunda falange abriría huecos visibles al cerrar el puño. Por eso se usa **una sola articulación por dedo**, que permite gestos suaves, señalar y sujetar objetos sin romper la malla.
- Los pesos se reparten con una transición suave desde la palma; el pulgar conserva un 30 % de peso de la mano en la base para que el pliegue no se separe.
- Para curls fuertes (más de ~40°) la malla original puede mostrar pequeñas costuras; es una limitación del modelo de Tripo, no del rig.

## Pesos

- Pintado manual por zonas (brazo, pierna, cabeza, torso) con mezclas suaves por altura y por distancia al eje del brazo.
- **10 pasadas de suavizado** entre vértices vecinos y máximo **4 influencias** por vértice (requisito de glTF).
- No se usó *Automatic Weights*: falla en esta malla por las 126 islas y los bordes abiertos.

## Logo en el chaleco y el bolsillo

- `30-logo-assets.py` recorta el logo original, elimina el fondo blanco por inundación desde los bordes (respetando los blancos interiores del icono) y genera dos versiones en `assets/`: transparente y con borde blanco.
- `31-logo-decal.py` crea dos mallas de calcomanía que se adaptan a la superficie con raycasts:
  - **Espalda:** logo grande centrado en la zona amarilla entre los tirantes reflectivos, por encima de la banda gris.
  - **Bolsillo delantero:** logo pequeño sobre el cuerpo del bolsillo cargo del muslo izquierdo, debajo de la solapa.
- Las UV se orientan para que el logo no salga espejado al verse desde atrás.
- Los pesos de cada vértice de la calcomanía se copian del vértice más cercano del cuerpo, así el logo se deforma con el chaleco y el muslo en todas las animaciones.
- Los materiales del logo usan `alphaMode: BLEND`; el cuerpo usa material **doble cara** (`doubleSided: true`) porque la malla de Tripo son conchas superpuestas y, con backface culling, aparecían costuras oscuras.

## Animaciones (24 fps)

| Acción | Duración | Tipo | Contenido |
| --- | --- | --- | --- |
| `Idle` | 4,0 s (0-96) | bucle | respiración, balanceo de brazos y micro-movimiento de cabeza |
| `Caminar` | 1,333 s (0-32) | bucle | contacto derecho, paso, contacto izquierdo, paso; brazos en contrafase y cadera con sube y baja |
| `Saludar` | 2,208 s (0-53) | una vez | anticipo, subida del brazo derecho y dos saludos con la mano |

- El primer y el último frame de los bucles coinciden, así que el clip repite sin salto.
- Los pies quedan a ±6 mm del suelo; se puede corregir moviendo `hips` en Z si se necesita contacto exacto.

## Reproducir el proceso

```powershell
$b = "C:\Program Files\Blender Foundation\Blender 5.3\blender.exe"

# 1. Rig base de 22 huesos y animaciones
& $b --background --python tools\blender\constructor\1-analizar.py
& $b --background --python tools\blender\constructor\4-rig.py
& $b --background --python tools\blender\constructor\10-animaciones.py
& $b --background --python tools\blender\constructor\11-validar-anim.py

# 2. Huesos de dedos sobre el rig final
& $b --background --python tools\blender\constructor\40-huesos-dedos.py

# 3. Logo: recorte, calcomanías y render de control
python tools\blender\constructor\30-logo-assets.py
& $b --background --python tools\blender\constructor\31-logo-decal.py
& $b --background --python tools\blender\constructor\32-render-logo.py

# 4. Exportar, verificar estructura y reimportar
& $b --background --python tools\blender\constructor\50-exportar-final.py
python tools\blender\constructor\51-verificar-glb.py
& $b --background --python tools\blender\constructor\52-verificar-import.py
```

Rutas configurables con `CONSTRUCTOR_GLB`, `CONSTRUCTOR_WORK`, `CONSTRUCTOR_ANIM` y `CONSTRUCTOR_ROOT`.

## Validación en web

El GLB se cargó con `GLTFLoader` de three.js en un visor local (`.work/viewer/index.html`): **30 huesos**, 3 clips (`Caminar` 1,33 s, `Idle` 4,00 s, `Saludar` 2,21 s), los dos logos visibles y las animaciones moviendo el esqueleto sin errores. El cuerpo se exporta con `doubleSided: true` para que las conchas superpuestas no muestren costuras oscuras.

## Integración web

El CRM carga `server/media/ingeniero.glb` como asistente 3D; usa los clips `Idle` y `Saludar` (el clip `Caminar` queda disponible para futuras pantallas).

## Pendiente opcional

- Retopología manual en quads de cuerpo/ropa si se necesita deformación extrema o esculpido.
- Segunda falange en los dedos si se remalla la mano (la malla actual abre huecos al hacer un puño cerrado).
- IK de pies para pisar exactamente el suelo y clips nuevos (correr, agacharse, cargar).
