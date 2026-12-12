"""Alba Salud · generador de la identidad visual.

Dibuja con geometría propia el símbolo, los logos, el avatar de Eloísa, los
íconos web y la imagen para redes, y los escribe en public/brand/. El texto
se convierte a curvas desde Outfit (OFL), la misma fuente de la interfaz, así
que los SVG no dependen de fuentes instaladas.

Uso (desde frontend/):
    pip install fonttools brotli uharfbuzz pillow
    python3 scripts/brand/generar_marca.py
Requiere rsvg-convert (librsvg) para exportar los PNG.
"""
from __future__ import annotations

import io
import math
import subprocess
import tempfile
from pathlib import Path

import uharfbuzz as hb
from fontTools.ttLib import TTFont
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]  # frontend/
OUT = ROOT / "public" / "brand"
FONT_WOFF2 = OUT / "fonts" / "outfit-latin-variable.woff2"

# ============================================================== paleta
# Alba: el naranjo del amanecer. 400 es el color de marca (rellenos, sol,
# orbe); 600 es el de acción y texto (5,2:1 sobre blanco).
ALBA = {
    "50": "#FDF6F1", "100": "#FBEDE4", "150": "#F6DCCD", "200": "#F0C3A9",
    "300": "#E89B7A", "400": "#D97757", "500": "#C4613F", "600": "#B0502C",
    "700": "#8F3F21", "800": "#6E301A", "900": "#4A2112",
}
# Arena: lienzo casi neutro y tinta cálida. El calor lo pone el naranjo.
ARENA = {
    "canvas": "#F7F6F4", "surface": "#FFFFFF", "sunk": "#F1EFEC",
    "border": "#ECE5DD", "border-strong": "#D6CCC1", "faint": "#9A8F85",
    "muted": "#6B6158", "secondary": "#5E544C", "ink": "#221C18", "noche": "#1A1512",
}
SOL = ALBA["400"]
ACCION = ALBA["600"]
TINTA = ARENA["ink"]
SECUNDARIO = ARENA["secondary"]
NOCHE = ARENA["noche"]
CREMA = "#FFFBF7"
CREMA_2 = "#D9CFC4"  # "salud" sobre noche

NOMBRE = "Alba Salud"


# ============================================================== texto en curvas
class _Pen:
    def __init__(self, dx: float, dy: float, s: float):
        self.d: list[str] = []
        self.dx, self.dy, self.s = dx, dy, s

    def _p(self, x, y):
        return f"{self.dx + x * self.s:.2f} {self.dy - y * self.s:.2f}"

    def moveTo(self, p):
        self.d.append("M" + self._p(*p))

    def lineTo(self, p):
        self.d.append("L" + self._p(*p))

    def qCurveTo(self, *pts):
        *offs, end = pts
        if not offs:
            self.lineTo(end)
            return
        for i, off in enumerate(offs):
            on = end if i == len(offs) - 1 else ((off[0] + offs[i + 1][0]) / 2, (off[1] + offs[i + 1][1]) / 2)
            self.d.append("Q" + self._p(*off) + " " + self._p(*on))

    def curveTo(self, a, b, c):
        self.d.append("C" + self._p(*a) + " " + self._p(*b) + " " + self._p(*c))

    def closePath(self):
        self.d.append("Z")

    def endPath(self):
        pass


_BLOB: hb.Blob | None = None


def _ttf_blob() -> hb.Blob:
    global _BLOB
    if _BLOB is None:
        f = TTFont(str(FONT_WOFF2))
        f.flavor = None
        buf = io.BytesIO()
        f.save(buf)
        _BLOB = hb.Blob(buf.getvalue())
    return _BLOB


def texto(t: str, peso: float, size: float, x: float, base: float, tracking: float = -0.015) -> tuple[str, float]:
    """(d, ancho) del texto t en Outfit al peso dado. tracking en em."""
    font = hb.Font(hb.Face(_ttf_blob()))
    font.set_variations({"wght": peso})
    upem = font.face.upem
    s = size / upem
    buf = hb.Buffer()
    buf.add_str(t)
    buf.guess_segment_properties()
    hb.shape(font, buf, {"kern": True})
    pen_x = 0.0
    parts = []
    n = len(buf.glyph_infos)
    for i, (info, pos) in enumerate(zip(buf.glyph_infos, buf.glyph_positions)):
        pen = _Pen(x + (pen_x + pos.x_offset) * s, base - pos.y_offset * s, s)
        font.draw_glyph_with_pen(info.codepoint, pen)
        parts.append("".join(pen.d))
        pen_x += pos.x_advance + (tracking * upem if i < n - 1 else 0)
    return "".join(parts), pen_x * s


# ============================================================== símbolo
# Caja de diseño 100 × 100. Medio sol que asoma sobre el horizonte y tres
# líneas de reflejo que se acortan: el amanecer sobre agua quieta.
SOL_BASE, SOL_R = 55.0, 27.0
LINEAS = [(62.0, 84.0), (72.5, 58.0), (83.0, 30.0)]  # (y, ancho)
LINEA_H = 6.5
SIMBOLO_BBOX = (8.0, 28.0, 92.0, 89.5)  # x0, y0, x1, y1 visibles

# Versión para 16–32 px: dos líneas y trazo más grueso.
SOL_BASE_S, SOL_R_S = 52.0, 31.0
LINEAS_S = [(60.0, 90.0), (76.0, 54.0)]
LINEA_H_S = 10.0
SIMBOLO_S_BBOX = (5.0, 21.0, 95.0, 86.0)


def simbolo(sol: str, mar: str, *, pequeno: bool = False) -> str:
    base, r, lineas, h = (SOL_BASE_S, SOL_R_S, LINEAS_S, LINEA_H_S) if pequeno else (SOL_BASE, SOL_R, LINEAS, LINEA_H)
    g = [f'<path d="M{50 - r:g} {base:g}A{r:g} {r:g} 0 0 1 {50 + r:g} {base:g}Z" fill="{sol}"/>']
    for y, w in lineas:
        g.append(f'<rect x="{50 - w / 2:g}" y="{y:g}" width="{w:g}" height="{h:g}" rx="{h / 2:g}" fill="{mar}"/>')
    return "".join(g)


def colocar(contenido: str, x: float, y: float, k: float) -> str:
    return f'<g transform="translate({x:.2f} {y:.2f}) scale({k:.4f})">{contenido}</g>'


def svg(w: float, h: float, cuerpo: str, titulo: str, defs: str = "") -> str:
    d = f"<defs>{defs}</defs>" if defs else ""
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" width="{w:g}" height="{h:g}" viewBox="0 0 {w:g} {h:g}" '
        f'role="img" aria-label="{titulo}"><title>{titulo}</title>{d}{cuerpo}</svg>\n'
    )


# ============================================================== logos
TAM = 100.0  # tamaño del texto del logo
ASC = 0.723 * TAM  # alto de la ascendente de "l" y "b"


def firma(sol, mar, c_alba, c_salud, *, simbolo_visible=True):
    """Logo horizontal: símbolo + 'alba salud'. Devuelve (cuerpo, w, h)."""
    pad = 0.0
    alto_vis = 0.92 * TAM  # el símbolo va de la ascendente a un poco bajo la línea base
    x0, y0, x1, y1 = SIMBOLO_BBOX
    k = alto_vis / (y1 - y0)
    base = pad + ASC  # línea base
    partes = []
    x = pad
    if simbolo_visible:
        top = base - ASC
        partes.append(colocar(simbolo(sol, mar), x - x0 * k, top - y0 * k, k))
        x += (x1 - x0) * k + 0.32 * TAM
    d1, w1 = texto("alba", 600, TAM, x, base)
    partes.append(f'<path d="{d1}" fill="{c_alba}"/>')
    x += w1 + 0.25 * TAM
    d2, w2 = texto("salud", 340, TAM, x, base)
    partes.append(f'<path d="{d2}" fill="{c_salud}"/>')
    x += w2
    alto = base + (y1 - y0) * k - ASC  # hasta el fondo del símbolo
    alto = max(alto, base + 0.02 * TAM)
    return "".join(partes), x + pad, alto + pad


def firma_vertical(sol, mar, c_alba, c_salud):
    x0, y0, x1, y1 = SIMBOLO_BBOX
    _, w1 = texto("alba", 600, TAM, 0, 0)
    _, w2 = texto("salud", 340, TAM, 0, 0)
    ancho_txt = w1 + 0.25 * TAM + w2
    k = 1.55 * TAM / (x1 - x0)
    w_sim = (x1 - x0) * k
    h_sim = (y1 - y0) * k
    ancho = max(ancho_txt, w_sim)
    partes = [colocar(simbolo(sol, mar), (ancho - w_sim) / 2 - x0 * k, -y0 * k, k)]
    base = h_sim + 0.42 * TAM + ASC
    xt = (ancho - ancho_txt) / 2
    d1, _ = texto("alba", 600, TAM, xt, base)
    d2, _ = texto("salud", 340, TAM, xt + w1 + 0.25 * TAM, base)
    partes.append(f'<path d="{d1}" fill="{c_alba}"/><path d="{d2}" fill="{c_salud}"/>')
    return "".join(partes), ancho, base + 0.02 * TAM


VARIANTES = {
    # nombre: (sol, mar, alba, salud) — "claro" significa para fondos claros
    "color": (SOL, TINTA, TINTA, SECUNDARIO),
    "noche": (SOL, CREMA, CREMA, CREMA_2),
    "tinta": (TINTA, TINTA, TINTA, TINTA),
    "blanco": ("#FFFFFF", "#FFFFFF", "#FFFFFF", "#FFFFFF"),
}


def escribir(ruta: Path, contenido: str):
    ruta.parent.mkdir(parents=True, exist_ok=True)
    ruta.write_text(contenido, encoding="utf-8")


def png(svg_path: Path, out: Path, w: int, h: int | None = None):
    args = ["rsvg-convert", "-w", str(w)]
    if h:
        args += ["-h", str(h)]
    subprocess.run(args + [str(svg_path), "-o", str(out)], check=True)


def generar_logos():
    for nombre, (sol, mar, ca, cs) in VARIANTES.items():
        cuerpo, w, h = firma(sol, mar, ca, cs)
        escribir(OUT / "logo" / f"alba-salud-{nombre}.svg", svg(w, h, cuerpo, f"{NOMBRE}"))
        cuerpo, w, h = firma_vertical(sol, mar, ca, cs)
        escribir(OUT / "logo" / f"alba-salud-vertical-{nombre}.svg", svg(w, h, cuerpo, f"{NOMBRE}"))
        x0, y0, x1, y1 = SIMBOLO_BBOX
        sim = colocar(simbolo(sol, mar), -x0, -y0, 1)
        escribir(OUT / "logo" / f"alba-simbolo-{nombre}.svg", svg(x1 - x0, y1 - y0, sim, f"{NOMBRE}, símbolo"))


# ============================================================== íconos
def icono(fondo: str, sol: str, mar: str, *, lado=512, radio=0.225, margen=0.155, pequeno=False, sangrado=False) -> str:
    """Ícono cuadrado con el símbolo centrado ópticamente."""
    x0, y0, x1, y1 = SIMBOLO_S_BBOX if pequeno else SIMBOLO_BBOX
    util = lado * (1 - 2 * margen)
    k = util / (x1 - x0)
    cx_vis, cy_vis = (x0 + x1) / 2, (y0 + y1) / 2
    tx = lado / 2 - cx_vis * k
    ty = lado / 2 - cy_vis * k
    fondo_svg = (
        f'<rect width="{lado}" height="{lado}" fill="{fondo}"/>' if sangrado
        else f'<rect width="{lado}" height="{lado}" rx="{lado * radio:g}" fill="{fondo}"/>'
    )
    return fondo_svg + colocar(simbolo(sol, mar, pequeno=pequeno), tx, ty, k)


def generar_iconos():
    escribir(OUT / "icon" / "alba-icono.svg", svg(512, 512, icono(SOL, CREMA, CREMA), f"{NOMBRE}"))
    escribir(OUT / "icon" / "alba-icono-noche.svg", svg(512, 512, icono(NOCHE, SOL, CREMA), f"{NOMBRE}"))
    escribir(OUT / "icon" / "alba-icono-crema.svg", svg(512, 512, icono(ALBA["50"], SOL, TINTA), f"{NOMBRE}"))

    web = OUT / "web"
    web.mkdir(parents=True, exist_ok=True)
    # favicon.svg: versión de dos líneas, legible a 16 px.
    fav = svg(64, 64, icono(SOL, CREMA, CREMA, lado=64, radio=0.25, margen=0.13, pequeno=True), NOMBRE)
    escribir(web / "favicon.svg", fav)

    with tempfile.TemporaryDirectory() as tmp:
        tmp = Path(tmp)
        pequeno = tmp / "pequeno.svg"
        escribir(pequeno, fav)
        grande = tmp / "grande.svg"
        escribir(grande, svg(512, 512, icono(SOL, CREMA, CREMA), NOMBRE))
        apple = tmp / "apple.svg"  # iOS recorta las esquinas: fondo a sangre
        escribir(apple, svg(180, 180, icono(SOL, CREMA, CREMA, lado=180, margen=0.2, sangrado=True), NOMBRE))
        mask = tmp / "mask.svg"  # zona segura: círculo del 80 %
        escribir(mask, svg(512, 512, icono(SOL, CREMA, CREMA, margen=0.27, sangrado=True), NOMBRE))

        for px in (16, 32, 48):
            png(pequeno, web / f"favicon-{px}.png", px)
        png(grande, web / "icon-192.png", 192)
        png(grande, web / "icon-512.png", 512)
        png(apple, web / "apple-touch-icon.png", 180)
        png(mask, web / "maskable-512.png", 512)

        imgs = [Image.open(web / f"favicon-{px}.png").convert("RGBA") for px in (16, 32, 48)]
        imgs[2].save(web / "favicon.ico", sizes=[(16, 16), (32, 32), (48, 48)], append_images=imgs[:2])

    # Safari pinned tab: silueta monocroma.
    x0, y0, x1, y1 = SIMBOLO_S_BBOX
    k = 16 / (x1 - x0)
    pin = colocar(simbolo("#000", "#000", pequeno=True), -x0 * k, 8 - (y0 + y1) / 2 * k, k)
    escribir(web / "safari-pinned-tab.svg", svg(16, 16, pin, NOMBRE))

    escribir(web / "site.webmanifest", """{
  "name": "Alba Salud",
  "short_name": "Alba Salud",
  "description": "Coordinación quirúrgica preventiva. Eloísa confirma; tu equipo decide.",
  "lang": "es-CL",
  "start_url": "/",
  "scope": "/",
  "display": "standalone",
  "background_color": "#F7F6F4",
  "theme_color": "#F7F6F4",
  "icons": [
    { "src": "icon-192.png", "sizes": "192x192", "type": "image/png", "purpose": "any" },
    { "src": "icon-512.png", "sizes": "512x512", "type": "image/png", "purpose": "any" },
    { "src": "maskable-512.png", "sizes": "512x512", "type": "image/png", "purpose": "maskable" }
  ]
}
""")


# ============================================================== Eloísa
def avatar_eloisa(lado=64, uid="e") -> tuple[str, str]:
    """El sol entero: Eloísa es la presencia cálida que acompaña. (defs, cuerpo)"""
    c = lado / 2
    r = lado * 0.46
    defs = (
        f'<radialGradient id="{uid}-cuerpo" cx="0.5" cy="0.36" r="0.66">'
        f'<stop offset="0" stop-color="#FDE6D8"/><stop offset="0.42" stop-color="{ALBA["300"]}"/>'
        f'<stop offset="0.85" stop-color="{ALBA["400"]}"/><stop offset="1" stop-color="{ALBA["500"]}"/></radialGradient>'
    )
    cuerpo = f'<circle cx="{c:g}" cy="{c:g}" r="{r:g}" fill="url(#{uid}-cuerpo)"/>'
    return defs, cuerpo


def generar_eloisa():
    defs, cuerpo = avatar_eloisa(64)
    escribir(OUT / "eloisa" / "eloisa-avatar.svg", svg(64, 64, cuerpo, "Eloísa", defs))
    # Firma de Eloísa: avatar + nombre, para la consola y presentaciones.
    tam = 100
    defs, cuerpo = avatar_eloisa(round(0.9 * tam), "f")
    asc = 0.723 * tam
    lado = 0.9 * tam
    d, w = texto("Eloísa", 500, tam, lado + 0.28 * tam, 0.81 * tam)
    for nombre, color in (("color", TINTA), ("noche", CREMA)):
        cuerpo_txt = cuerpo + f'<path d="{d}" fill="{color}"/>'
        escribir(OUT / "eloisa" / f"eloisa-firma-{nombre}.svg",
                 svg(lado + 0.28 * tam + w, lado, cuerpo_txt, "Eloísa", defs))
    _ = asc


# ============================================================== redes
def generar_og():
    W, H = 1200, 630
    defs = (
        f'<radialGradient id="halo" cx="0.5" cy="0.5" r="0.5">'
        f'<stop offset="0" stop-color="{ALBA["200"]}" stop-opacity="0.75"/>'
        f'<stop offset="0.55" stop-color="{ALBA["100"]}" stop-opacity="0.55"/>'
        f'<stop offset="1" stop-color="{ARENA["canvas"]}" stop-opacity="0"/></radialGradient>'
        f'<linearGradient id="sol" x1="0" y1="0" x2="0" y2="1">'
        f'<stop offset="0" stop-color="{ALBA["300"]}"/><stop offset="1" stop-color="{ALBA["400"]}"/></linearGradient>'
    )
    p = [f'<rect width="{W}" height="{H}" fill="{ARENA["canvas"]}"/>']
    # amanecer a la derecha
    cx, base, r = 1010, 452, 168
    p.append(f'<ellipse cx="{cx}" cy="{base}" rx="420" ry="330" fill="url(#halo)"/>')
    p.append(f'<path d="M{cx - r} {base}A{r} {r} 0 0 1 {cx + r} {base}Z" fill="url(#sol)"/>')
    for i, (dy, ancho, color) in enumerate([(24, 640, ALBA["400"]), (60, 430, ALBA["300"]), (96, 240, ALBA["200"])]):
        p.append(f'<rect x="{cx - ancho / 2}" y="{base + dy}" width="{ancho}" height="20" rx="10" fill="{color}"/>')
    # logo
    cuerpo, w, h = firma(SOL, TINTA, TINTA, SECUNDARIO)
    k = 58 / ASC
    p.append(f'<g transform="translate(80 72) scale({k:.4f})">{cuerpo}</g>')
    # titular
    d1, _ = texto("Coordinación quirúrgica", 560, 64, 80, 330)
    d2, _ = texto("preventiva.", 560, 64, 80, 410)
    d3, _ = texto("Eloísa confirma; tu equipo decide.", 400, 28, 82, 520, -0.005)
    p.append(f'<path d="{d1}" fill="{TINTA}"/><path d="{d2}" fill="{ACCION}"/><path d="{d3}" fill="{SECUNDARIO}"/>')
    contenido = svg(W, H, "".join(p), "Alba Salud · Coordinación quirúrgica preventiva", defs)
    escribir(OUT / "social" / "og-1200x630.svg", contenido)
    png(OUT / "social" / "og-1200x630.svg", OUT / "social" / "og-1200x630.png", W, H)


if __name__ == "__main__":
    generar_logos()
    generar_iconos()
    generar_eloisa()
    generar_og()
    print("Marca generada en", OUT)
