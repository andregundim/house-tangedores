# Gera o lettering "TANGEDORES" no mesmo estilo do HOUSE (traço monolinha
# arredondado, letras altas, faixa horizontal recortada no meio).
H=260; S=23; h=S/2
import os
GAP=tuple(int(v) for v in os.environ.get('GAP','92,169').split(','))
def glyph(ch, w=62):
    x0,x1=h,w-h; y0,y1=h,H-h; r=(x1-x0)/2; cx=w/2; bar=GAP[1]+h+2
    P={
     'T': f"M{x0} {y0}H{x1}M{cx} {y0}V{y1}",
     'A': f"M{x0} {y1}V{y0+r}A{r} {r} 0 0 1 {x1} {y0+r}V{y1}M{x0} {bar}H{x1}",
     'N': f"M{x0} {y1}V{y0}L{x1} {y1}V{y0}",
     'G': f"M{x1} {y0+r}A{r} {r} 0 0 0 {x0} {y0+r}V{y1-r}A{r} {r} 0 0 0 {x1} {y1-r}V{bar}H{cx}",
     'E': f"M{x1} {y0}H{x0}V{y1}H{x1}M{x0} {bar}H{x1-6}",
     'D': f"M{x0} {y0}H{cx}A{r} {r} 0 0 1 {x1} {y0+r}V{y1-r}A{r} {r} 0 0 1 {cx} {y1}H{x0}Z",
     'O': f"M{x0} {y0+r}A{r} {r} 0 0 1 {x1} {y0+r}V{y1-r}A{r} {r} 0 0 1 {x0} {y1-r}Z",
     'R': f"M{x0} {y1}V{y0}H{cx}A{r} {r} 0 0 1 {x1} {y0+r}V{bar-r}A{r} {r} 0 0 1 {cx} {bar}H{x0}M{cx} {bar}L{x1} {y1}",
     'S': f"M{x1} {y0+r}A{r} {r} 0 0 0 {x0} {y0+r}V{H/2-r}A{r} {r} 0 0 0 {cx} {H/2}A{r} {r} 0 0 1 {x1} {H/2+r}V{y1-r}A{r} {r} 0 0 1 {x0} {y1-r}",
     'H': f"M{x0} {y0}V{y1}M{x1} {y0}V{y1}M{x0} {bar}H{x1}",
     'U': f"M{x0} {y0}V{y1-r}A{r} {r} 0 0 0 {x1} {y1-r}V{y0}",
    }
    return P[ch]
def word(text, pitch, widths={}, start=0):
    parts=[];x=start
    for ch in text:
        w=widths.get(ch,62)
        parts.append(f'<path transform="translate({x} 0)" d="{glyph(ch,w)}"/>')
        x+=w+pitch
    return ''.join(parts), x-pitch
def svg(text, pitch, color, cut=True, sub=None, pad=0):
    body,width=word(text,pitch,{'E':54,'T':58})
    W=width+2*pad
    mask=f'<mask id="cut"><rect x="-50" y="-50" width="{W+100}" height="{H+100}" fill="#fff"/><rect x="-50" y="{GAP[0]}" width="{W+100}" height="{GAP[1]-GAP[0]}" fill="#000"/></mask>' if cut else ''
    subt=''
    if sub:
        subt=f'<text x="{W/2}" y="{(GAP[0]+GAP[1])/2+11}" text-anchor="middle" font-family="Comfortaa HOUSE, Comfortaa, sans-serif" font-size="34" letter-spacing="14" fill="{color}">{sub}</text>'
    return f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="{-pad} 0 {W} {H}" role="img" aria-label="{text.title()}"><defs>{mask}</defs><g {'mask="url(#cut)"' if cut else ''} fill="none" stroke="{color}" stroke-width="{S}" stroke-linecap="round" stroke-linejoin="round">{body}</g>{subt}</svg>'''
import sys
open('house-test.svg','w').write(svg('HOUSE',95,'#fff'))
open('tangedores-nocut.svg','w').write(svg('TANGEDORES',38,'#fff',cut=False))
open('tangedores-white.svg','w').write(svg('TANGEDORES',60,'#fff'))
open('tangedores-dark.svg','w').write(svg('TANGEDORES',60,'#262626'))
