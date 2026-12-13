# Soldador 3D (modelo de referencia)

> **El CRM ya usa el ingeniero:** el asistente 3D carga `server/media/ingeniero.glb`,
> exportado desde el constructor Fundaserinco. Este documento queda como referencia
> del pipeline del soldador original.
>
> **Constructor Fundaserinco:** el personaje `constructor fundaserinco.glb` también
> quedó con topología limpia, esqueleto de 30 huesos (con dedos), animaciones
> (`Idle`, `Caminar`, `Saludar`) y el logo de Fundaserinco en la espalda del chaleco
> y en el bolsillo delantero. Los scripts y el detalle están en
> [`constructor/README.md`](constructor/README.md). El GLB web es
> `constructor fundaserinco animado.glb` y el `.blend` editable es
> `constructor fundaserinco rig.blend`.

El soldador que abre el chat es un modelo de Tripo (`soldador.glb`) al que se le hizo
**topología corregida, esqueleto y animaciones** en Blender 5.3 con estos scripts.
El resultado del soldador quedó en `server/media/soldador.glb` (~1.4 MB, 20 huesos y 3 clips) como referencia; la web ya no lo carga.

## 1. Rig (`1-rig.py`)

- Importa el GLB original, limpia la malla y crea el armature:
  `hips`, `spine`, `chest`, `neck`, `head`, clavículas y brazos
  (`shoulder` / `upper_arm` / `forearm` / `hand`) y piernas (`thigh` / `shin` / `foot`),
  con las articulaciones colocadas sobre el eje real del brazo medido en la malla.
- **Roll alineado** en cada hueso (`align_roll`) para que el codo flexione en un solo eje:
  brazos con el eje Z hacia atrás, piernas y columna hacia adelante.
- Pesa con *Automatic Weights*, corrige las islas sueltas del modelo de Tripo (cordones
  del delantal, hebillas) y **suaviza los pesos de hombro, brazo, antebrazo y mano**
  (5 pasadas al 55% con los vértices vecinos), que es lo que quita el pinzamiento del
  codo y del hombro al doblar el brazo para cruzarlo sobre el pecho.

## 2. Animaciones (`2-animaciones.py`)

Las poses se escriben **apuntando huesos a direcciones del mundo** (`apuntar()`), no con
ángulos Euler a ojo: se indica hacia dónde va el brazo, el antebrazo y la mano, y el script
calcula la rotación local respetando la cadena ya posada. Los ángulos están tomados de los
rangos funcionales del hombro y del codo (abducción 40-50°, flexión 15-25°, flexión de codo
20-45°, supinación moderada del antebrazo, giro de tronco 10° y de cabeza 13°).

| Acción    | Uso | Duración |
|-----------|-----|----------|
| `Idle`    | brazos junto al cuerpo con respiración y balanceo suave, en bucle | 4 s |
| `Saludo`  | anticipo, subida de los brazos y cruce hasta apoyar el puño en el mentón (una vez) | 1,17 s |
| `Pensando` | se queda pensando con los brazos cruzados y el puño en el mentón, con micro-balanceo y respiración, en bucle | 4 s |

- El suavizado de pesos de los brazos son **5 pasadas al 55%** sobre los vértices vecinos:
  es lo que permite doblar el codo casi 150° en la pose de brazos cruzados sin que el
  hombro ni el codo se pincen.
- El modelo tiene los brazos cortos (antebrazo 0,118 y mano 0,078 sobre una altura de 1):
  por eso el codo queda a la altura del pecho en lugar de colgar a la cintura como en una
  persona real; es la pose más parecida que permite la malla.



## 3. Exportar (`3-exportar-glb.py`)

- Limpia vértices sueltos, decima a ~20 800 triángulos y baja las texturas
  (base color 1024, normal 512, rugosidad/metal 512).
- Exporta a `server/media/soldador.glb` con las tres animaciones por separado.

## 4. Pose pensativa medida en el modelo de referencia

`soldador pensativo.glb` (Tripo, 48 438 triángulos) es la pose que queremos para el chat
abierto, pero es una malla estática (sin huesos). En vez de usar dos modelos, la pose se
**reproduce en el rig** con IK de dos huesos:

- `7-silueta-referencia.py` dibuja la silueta del modelo de referencia en ASCII (vista
  frontal y cortes en profundidad). De ahí salen los objetivos: puño derecho bajo el
  mentón (x≈0,03 · y≈-0,10 · z≈0,75) y mano izquierda bajo el codo derecho.
- `2-animaciones.py` coloca los brazos con `ik_brazo(lado, muñeca, dirección de la mano,
  pista del codo, giro)`: lleva la muñeca al objetivo y abre el codo hacia la pista, con
  las longitudes reales de los huesos. Así el puño queda bajo el mentón y el codo derecho
  apoyado sobre la mano izquierda, como en la referencia.
- `5-comparar-pensando.py` renderiza el rig y la referencia lado a lado en `.work/`
  (`cmp-frente.jpg`, `cmp-perfil.jpg`, `cmp-detalle.jpg`) para ajustar los objetivos.

```bash
"C:\Program Files\Blender Foundation\Blender 5.3\blender.exe" --background --python tools/blender/1-rig.py
"C:\Program Files\Blender Foundation\Blender 5.3\blender.exe" --background --python tools/blender/2-animaciones.py
"C:\Program Files\Blender Foundation\Blender 5.3\blender.exe" --background --python tools/blender/3-exportar-glb.py
```

```bash
# solo para revisar la pose contra la referencia
set SOLDADOR_RIG=C:\Users\User1\Desktop\luxe grip CRM\.work\soldador_anim4.blend
"C:\Program Files\Blender Foundation\Blender 5.3\blender.exe" --background --python tools/blender/5-comparar-pensando.py
```

Los `.blend` intermedios se guardan en `.work/` (ignorado por git). El archivo editable ya
rigueado está en el escritorio: `glb crm luxe grip/soldador-animado.blend`.

## En la web

`index.html` carga `three.js` (vendorizado en `server/media/three.module.min.js` y
`three.core.min.js`) sólo después del login, con `GLTFLoader.js` y
`BufferGeometryUtils.js`. El visor está en el bloque `<script type="module">` del final:
muestra el `Idle` en bucle, con el clic reproduce `Saludo` (sube los brazos y cruza hasta
el puño en el mentón) y deja `Pensando` en bucle mientras el chat siga abierto; al cerrar
el chat vuelve a `Idle`. Si el navegador no tiene WebGL, ahorra datos o falla la descarga,
el lanzador cae al botón circular de antes.

El clip en curso se puede leer en el DOM: `#ai-fab[data-clip]` (`Idle`, `Saludo` o
`Pensando`).

La URL del modelo lleva `?v=` para invalidar la caché del navegador cuando se reexporta el
GLB (subir el número al cambiar el modelo).

## 5. Esfera de vidrio del riel

`6-crear-esfera-vidrio.py` genera el GLB ligero del indicador y una imagen de vista previa
en `.work/`. El indicador actual del riel se dibuja con CSS y toma su color de la opción
**Color de la esfera** en Apariencia. El GLB se conserva como recurso de referencia; la
interfaz no necesita cargarlo para mostrar la esfera.

```bash
"C:\Program Files\Blender Foundation\Blender 5.3\blender.exe" --background --python tools/blender/6-crear-esfera-vidrio.py
```
