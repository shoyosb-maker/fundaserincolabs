"""Prepara el logo de Fundaserinco con fondo transparente y una versión con borde blanco."""
import os
import numpy as np
from PIL import Image, ImageFilter
from scipy import ndimage

SRC = r"D:\escritorio\Personal\trabajos web\imagenes fundaserinco pagina\imagenes  y videos landing page\logo.jpg"
DST = r"D:\escritorio\Personal\CRM FUNDASERINCO\assets"
os.makedirs(DST, exist_ok=True)

im = Image.open(SRC).convert("RGB")
rgb = np.asarray(im)
blanco = (rgb[:, :, 0] >= 238) & (rgb[:, :, 1] >= 238) & (rgb[:, :, 2] >= 238)
etiquetas, n = ndimage.label(blanco)
borde = set(np.unique(np.concatenate([etiquetas[0], etiquetas[-1], etiquetas[:, 0], etiquetas[:, -1]])))
borde.discard(0)
fuera = np.isin(etiquetas, list(borde))
alpha = np.where(fuera, 0, 255).astype(np.uint8)
# Suaviza el corte un píxel para que no quede borde duro
alpha = np.asarray(Image.fromarray(alpha).filter(ImageFilter.GaussianBlur(1.0))).astype(np.uint8)

rgba = np.dstack([rgb, alpha])
logo = Image.fromarray(rgba, "RGBA")
caja = logo.getbbox()
logo = logo.crop((max(0, caja[0] - 6), max(0, caja[1] - 6), min(logo.width, caja[2] + 6), min(logo.height, caja[3] + 6)))
if logo.width > 1400:
    logo = logo.resize((1400, round(logo.height * 1400 / logo.width)), Image.LANCZOS)
ruta = os.path.join(DST, "logo fundaserinco.png")
logo.save(ruta)
print("LOGO", ruta, logo.size)

# Versión con borde blanco para que resalte sobre el chaleco amarillo
a = np.asarray(logo).copy()
mascara = a[:, :, 3] > 10
borde_alpha = ndimage.binary_dilation(mascara, iterations=7).astype(np.uint8) * 255
fondo = np.zeros((a.shape[0], a.shape[1], 4), dtype=np.uint8)
fondo[:, :, 0:3] = 255
fondo[:, :, 3] = borde_alpha
fondo_img = Image.fromarray(fondo, "RGBA")
fondo_img.alpha_composite(logo)
ruta_borde = os.path.join(DST, "logo fundaserinco borde.png")
fondo_img.save(ruta_borde)
print("LOGO_BORDE", ruta_borde, fondo_img.size)
