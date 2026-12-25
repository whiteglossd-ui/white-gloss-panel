#!/usr/bin/env python3
"""Leitet alle Logo-Dateien des Panels aus dem Original ab.

Quelle ist ausschließlich brand/White-Gloss-Logo-Auto-korrigiert-transparent.png (2258 x 1079, RGBA).
Es wird nur beschnitten, skaliert (LANCZOS) und auf den dunklen Grund gelegt. Es wird nichts nachgezeichnet.

Aufruf (Python 3 mit Pillow):  python3 brand/make-assets.py
Erzeugt:
  public/wg-logo-mark.png          192 x 192, Fahrzeug als kleine Marke (36 bis 64 px im Panel)
  public/icon-192.png              192 x 192, App-Symbol und Favicon
  public/icon-512.png              512 x 512, App-Symbol
  public/icon-maskable-512.png     512 x 512, maskierbar, alles innerhalb der Schutzzone (Kreis, 80 % Durchmesser)
  public/apple-touch-icon.png      180 x 180, iOS-Startbildschirm
  assets/brand/logo-pdf.png        720 px breit, auf #0A0A0A gelegt, für den schwarzen PDF-Kopf
"""
import hashlib
from pathlib import Path
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
MASTER = ROOT / "brand" / "White-Gloss-Logo-Auto-korrigiert-transparent.png"
SHA256 = "474459a996ef1b5aba1d8eed7d5907275c6eda3867e7b07e01fd22cacdddfe48"
GROUND = (8, 9, 13)      # Token --logo-ground in public/tokens.css
PDF_BAND = (10, 10, 10)  # Kopfband der PDFs, siehe server/pdf-layout.mjs

if hashlib.sha256(MASTER.read_bytes()).hexdigest() != SHA256:
    raise SystemExit("Das Original stimmt nicht mit dem geprüften Stand überein.")

master = Image.open(MASTER).convert("RGBA")
W, H = master.size


def on_ground(size, content, width_share, ground=GROUND):
    """Legt content mittig auf eine quadratische Fläche, Breite = width_share * Kante."""
    canvas = Image.new("RGB", (size, size), ground)
    w = round(size * width_share)
    h = round(content.height * w / content.width)
    scaled = content.resize((w, h), Image.LANCZOS)
    canvas.paste(scaled, ((size - w) // 2, (size - h) // 2), scaled)
    return canvas


def save(img, rel):
    path = ROOT / rel
    img.save(path, optimize=True)
    print(f"{rel}: {img.size[0]}x{img.size[1]}, {path.stat().st_size} Byte")


# Volles Logo für die App-Symbole. Maskierbar: Die Bildhälfte-Diagonale muss in den Kreis mit 40 % Radius passen.
save(on_ground(192, master, 0.90), "public/icon-192.png")
save(on_ground(512, master, 0.90), "public/icon-512.png")
save(on_ground(512, master, 0.70), "public/icon-maskable-512.png")
save(on_ground(180, master, 0.92), "public/apple-touch-icon.png")

# Kleine Marke: nur das Fahrzeug (oberer Teil des Originals), mit etwas Rand.
car = master.crop((230, 0, 2040, 610))
save(on_ground(192, car, 0.92), "public/wg-logo-mark.png")

# Dasselbe volle Logo als WebP mit Transparenz: rund siebenmal kleiner, damit Anmeldung und Ladebild sofort stehen.
master.resize((520, round(H * 520 / W)), Image.LANCZOS).save(ROOT / "public/wg-logo-auto.webp", quality=82, alpha_quality=80, method=6)

# PDF-Kopf: flach auf die Bandfarbe, weil der Kopf nicht transparent sein muss. Farbe bleibt (die Schrift hat einen leichten Blaustich).
flat = Image.new("RGB", master.size, PDF_BAND)
flat.paste(master, mask=master.getchannel("A"))
pdf = flat.resize((720, round(H * 720 / W)), Image.LANCZOS)
save(pdf, "assets/brand/logo-pdf.png")
