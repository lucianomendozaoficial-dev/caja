"""Íconos de Caja (Mendoza Pay) · Python + Pillow.
Genera los PNG que pide el manifest:
    icon-192.png · icon-512.png · icon-maskable-512.png · apple-touch-icon.png · favicon-32.png
Correr desde la carpeta Caja:  python _icons.py
"""
from PIL import Image, ImageDraw, ImageFont
import os

BRAND = (37, 99, 235, 255)
DARK = (29, 29, 31, 255)
WHITE = (255, 255, 255, 255)


def font(size):
    for path in [r"C:\Windows\Fonts\seguibl.ttf", r"C:\Windows\Fonts\arialbd.ttf",
                 r"C:\Windows\Fonts\segoeuib.ttf", r"C:\Windows\Fonts\arial.ttf"]:
        if os.path.exists(path):
            try:
                return ImageFont.truetype(path, size)
            except Exception:
                pass
    return ImageFont.load_default()


def make_icon(size, radius_ratio=0.22, bg=BRAND, fg=WHITE, text="C", sub=None):
    img = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    r = int(size * radius_ratio)
    d.rounded_rectangle([0, 0, size - 1, size - 1], radius=r, fill=bg)
    f = font(int(size * (0.42 if not sub else 0.34)))
    bbox = d.textbbox((0, 0), text, font=f)
    w, h = bbox[2] - bbox[0], bbox[3] - bbox[1]
    dy = -int(size * 0.05) if sub else 0
    d.text(((size - w) / 2 - bbox[0], (size - h) / 2 - bbox[1] + dy), text, font=f, fill=fg)
    if sub:
        fs = font(int(size * 0.12))
        bs = d.textbbox((0, 0), sub, font=fs)
        ws, hs = bs[2] - bs[0], bs[3] - bs[1]
        d.text(((size - ws) / 2 - bs[0], size * 0.68), sub, font=fs, fill=(255, 255, 255, 220))
    return img


def make_maskable(size, bg=BRAND, fg=WHITE, text="C"):
    """Zona segura: el texto queda dentro del 80% central."""
    img = Image.new("RGBA", (size, size), bg)
    d = ImageDraw.Draw(img)
    f = font(int(size * 0.32))
    bbox = d.textbbox((0, 0), text, font=f)
    w, h = bbox[2] - bbox[0], bbox[3] - bbox[1]
    d.text(((size - w) / 2 - bbox[0], (size - h) / 2 - bbox[1]), text, font=f, fill=fg)
    return img


if __name__ == "__main__":
    make_icon(192).save("icon-192.png")
    make_icon(512).save("icon-512.png")
    make_icon(180).save("apple-touch-icon.png")
    make_icon(32, radius_ratio=0.24).save("favicon-32.png")
    make_maskable(512).save("icon-maskable-512.png")
    for n in ["icon-192.png", "icon-512.png", "apple-touch-icon.png", "favicon-32.png", "icon-maskable-512.png"]:
        print(n, os.path.getsize(n), "bytes")
