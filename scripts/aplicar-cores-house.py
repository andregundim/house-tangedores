"""Converte a paleta verde-água antiga para as cores da HOUSE.

Paleta oficial (manual da marca HOUSE): cinza-escuro #262626, branco,
azul #0061b2, turquesa #4bc0ca e verde-água claro #c7e5e3.
Este script troca toda cor da família verde-água antiga do site (matiz
140°–200°) por um tom do AZUL HOUSE com claridade equivalente, para manter
contraste e leitura. Cores funcionais (laranja de aviso, vermelho de erro) e os
cinzas neutros não são alteradas. Rode sobre os CSS anteriores à conversão.

Uso: python3 scripts/aplicar-cores-house.py src/theme-2026.css src/style.css src/main.js
"""
import colorsys
import re
import sys

HOUSE_HUE = 207 / 360      # matiz do azul oficial #0061b2
MAX_SAT = 1.0              # o azul da marca é saturado


def convert(r, g, b):
    h, l, s = colorsys.rgb_to_hls(r / 255, g / 255, b / 255)
    deg = h * 360
    if not (140 <= deg <= 200) or s < 0.05:
        return None
    # tons médios (botões, títulos, destaques) puxados para a claridade do #0061b2
    light = min(0.40, l * 1.25) if 0.18 < l <= 0.5 else l
    nr, ng, nb = colorsys.hls_to_rgb(HOUSE_HUE, light, min(s, MAX_SAT))
    return round(nr * 255), round(ng * 255), round(nb * 255)


def hex_sub(match):
    value = match.group(0)
    digits = value[1:]
    if len(digits) == 3:
        digits = ''.join(c * 2 for c in digits)
    r, g, b = (int(digits[i:i + 2], 16) for i in (0, 2, 4))
    new = convert(r, g, b)
    if not new:
        return value
    return '#%02x%02x%02x' % new


def rgb_sub(match):
    func, inner = match.group(1), match.group(2)
    parts = [p.strip() for p in inner.split(',')]
    try:
        r, g, b = (int(float(p)) for p in parts[:3])
    except ValueError:
        return match.group(0)
    new = convert(r, g, b)
    if not new:
        return match.group(0)
    return f"{func}({','.join([str(v) for v in new] + parts[3:])})"


HEX = re.compile(r'#(?:[0-9a-fA-F]{6}|[0-9a-fA-F]{3})(?![\w-])')
RGB = re.compile(r'(rgba?)\(([^)]*)\)')

for path in sys.argv[1:]:
    text = open(path, encoding='utf-8').read()
    if path.endswith('.js'):
        # no JS só mexe em cores dentro de strings de estilo, não em seletores/ids
        text2 = re.sub(r'(["\'`][^"\'`\n]*?)(#[0-9a-fA-F]{6}(?![\w-]))',
                       lambda m: m.group(1) + hex_sub(re.match(HEX, m.group(2))), text)
    else:
        text2 = HEX.sub(hex_sub, text)
    text2 = RGB.sub(rgb_sub, text2)
    changed = sum(1 for a, b in zip(re.findall(r'#[0-9a-fA-F]{3,6}\b|rgba?\([^)]*\)', text),
                                      re.findall(r'#[0-9a-fA-F]{3,6}\b|rgba?\([^)]*\)', text2)) if a != b)
    open(path, 'w', encoding='utf-8').write(text2)
    print(f'{path}: {changed} cores convertidas')
