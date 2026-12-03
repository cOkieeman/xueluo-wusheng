"""Generate branded ink-pine Android splash screens replacing Capacitor's default white splash."""
from __future__ import annotations

from pathlib import Path
from PIL import Image, ImageDraw, ImageFilter, ImageFont

FRONTEND_DIR = Path(__file__).resolve().parent.parent
RES_DIR = FRONTEND_DIR / "android" / "app" / "src" / "main" / "res"
HERO_ART = FRONTEND_DIR / "public" / "media" / "v0.1" / "cg_01.webp"

FONT_CANDIDATES = [
    Path(r"C:\Windows\Fonts\NotoSerifSC-VF.ttf"),
    Path(r"C:\Windows\Fonts\simsun.ttc"),
    Path(r"C:\Windows\Fonts\msyh.ttc"),
]

# Target drawable paths & sizes matching Capacitor Android template
SPLASH_TARGETS: list[tuple[str, int, int]] = [
    ("drawable/splash.png", 480, 800),
    ("drawable-port-mdpi/splash.png", 320, 480),
    ("drawable-port-hdpi/splash.png", 480, 800),
    ("drawable-port-xhdpi/splash.png", 720, 1280),
    ("drawable-port-xxhdpi/splash.png", 960, 1600),
    ("drawable-port-xxxhdpi/splash.png", 1280, 1920),
    ("drawable-land-mdpi/splash.png", 480, 320),
    ("drawable-land-hdpi/splash.png", 800, 480),
    ("drawable-land-xhdpi/splash.png", 1280, 720),
    ("drawable-land-xxhdpi/splash.png", 1600, 960),
    ("drawable-land-xxxhdpi/splash.png", 1920, 1280),
]

INK_PINE = (19, 32, 24)
BRASS = (223, 196, 146)
CREAM = (244, 239, 228)
CINNABAR = (156, 62, 42)


def load_font(size: int) -> ImageFont.FreeTypeFont | ImageFont.ImageFont:
    for fp in FONT_CANDIDATES:
        if fp.exists():
            try:
                return ImageFont.truetype(str(fp), size=size)
            except Exception:
                continue
    return ImageFont.load_default()


def render_splash(width: int, height: int, hero_src: Image.Image | None) -> Image.Image:
    base = Image.new("RGBA", (width, height), (*INK_PINE, 255))

    # Subtle atmospheric oil-art backdrop blended deeply into ink-pine
    if hero_src is not None:
        src_w, src_h = hero_src.size
        scale = max(width / src_w, height / src_h)
        nw, nh = int(src_w * scale) + 2, int(src_h * scale) + 2
        resized = hero_src.resize((nw, nh), Image.Resampling.LANCZOS)
        # Focus slightly right where Lin Pianpian gazes out
        crop_x = int(max(0, min(nw - width, (nw - width) * 0.65)))
        crop_y = int(max(0, min(nh - height, (nh - height) * 0.34)))
        cropped = resized.crop((crop_x, crop_y, crop_x + width, crop_y + height))
        cropped = cropped.filter(ImageFilter.GaussianBlur(radius=max(1.5, min(width, height) * 0.004)))
        veil = Image.new("RGBA", (width, height), (*INK_PINE, 208))
        art_layer = Image.alpha_composite(cropped.convert("RGBA"), veil)
        base = Image.alpha_composite(base, art_layer)

    # Radial dark pine vignette around edges + warm whisper glow near center
    overlay = Image.new("RGBA", (width, height), (0, 0, 0, 0))
    odraw = ImageDraw.Draw(overlay)
    short_side = min(width, height)

    # Subtle outer antique brass hairline frame
    inset = max(14, int(short_side * 0.055))
    corner_len = max(12, int(short_side * 0.04))
    line_w = max(1, int(round(short_side / 420)))
    frame_col = (*BRASS, 72)
    corner_col = (*BRASS, 168)

    odraw.rectangle(
        [inset, inset, width - inset, height - inset],
        outline=frame_col,
        width=line_w,
    )
    # Four classical seal corners
    for cx, cy, sx, sy in [
        (inset, inset, 1, 1),
        (width - inset, inset, -1, 1),
        (inset, height - inset, 1, -1),
        (width - inset, height - inset, -1, -1),
    ]:
        odraw.line([(cx, cy), (cx + sx * corner_len, cy)], fill=corner_col, width=line_w + 1)
        odraw.line([(cx, cy), (cx, cy + sy * corner_len)], fill=corner_col, width=line_w + 1)

    base = Image.alpha_composite(base, overlay)
    draw = ImageDraw.Draw(base)

    # Centered classical vertical title composition
    cx = width // 2
    title_size = max(28, int(short_side * 0.095))
    sub_size = max(11, int(short_side * 0.028))
    seal_size = max(24, int(short_side * 0.068))

    title_font = load_font(title_size)
    sub_font = load_font(sub_size)
    seal_font = load_font(max(10, int(seal_size * 0.42)))

    chars = list("雪落无声")
    char_step = int(title_size * 1.24)
    total_title_h = char_step * len(chars)
    start_y = int(height * 0.5 - total_title_h * 0.54)

    # Vermilion square seal "哀鸿" perched just above the vertical title
    seal_y = start_y - int(seal_size * 1.48)
    sx0 = cx - seal_size // 2
    sy0 = seal_y
    sx1 = sx0 + seal_size
    sy1 = sy0 + seal_size
    draw.rounded_rectangle([sx0, sy0, sx1, sy1], radius=max(2, seal_size // 10), fill=(*CINNABAR, 232))
    draw.rounded_rectangle(
        [sx0 + 2, sy0 + 2, sx1 - 2, sy1 - 2],
        radius=max(1, seal_size // 12),
        outline=(244, 232, 212, 160),
        width=max(1, line_w),
    )
    for idx, ch in enumerate("哀鸿"):
        bbox = draw.textbbox((0, 0), ch, font=seal_font)
        tw, th = bbox[2] - bbox[0], bbox[3] - bbox[1]
        tx = cx - tw // 2 - bbox[0]
        ty = sy0 + int(seal_size * (0.14 if idx == 0 else 0.53)) - bbox[1]
        draw.text((tx, ty), ch, font=seal_font, fill=(248, 241, 229, 245))

    # Vertical calligraphic main title
    for i, ch in enumerate(chars):
        bbox = draw.textbbox((0, 0), ch, font=title_font)
        tw, th = bbox[2] - bbox[0], bbox[3] - bbox[1]
        tx = cx - tw // 2 - bbox[0]
        ty = start_y + i * char_step - bbox[1]
        draw.text((tx, ty + max(1, line_w)), ch, font=title_font, fill=(8, 14, 10, 140))
        draw.text((tx, ty), ch, font=title_font, fill=(*CREAM, 248))

    # Subtle antique brass divider & period caption near lower safe area
    rule_y = start_y + total_title_h + int(short_side * 0.045)
    rule_half = max(18, int(short_side * 0.06))
    draw.line([(cx - rule_half, rule_y), (cx + rule_half, rule_y)], fill=(*BRASS, 130), width=max(1, line_w))

    caption = "顺治六年 · 早春北京"
    cbbox = draw.textbbox((0, 0), caption, font=sub_font)
    ctw = cbbox[2] - cbbox[0]
    draw.text(
        (cx - ctw // 2 - cbbox[0], rule_y + int(short_side * 0.032) - cbbox[1]),
        caption,
        font=sub_font,
        fill=(*BRASS, 214),
    )

    return base.convert("RGB")


def main() -> None:
    if not RES_DIR.exists():
        print("[stage-android-splash] Android res dir missing; skipping.")
        return

    hero_src = Image.open(HERO_ART).convert("RGBA") if HERO_ART.exists() else None
    count = 0
    for rel, w, h in SPLASH_TARGETS:
        out_path = RES_DIR / rel
        out_path.parent.mkdir(parents=True, exist_ok=True)
        img = render_splash(w, h, hero_src)
        img.save(out_path, format="PNG", optimize=True)
        count += 1
    print(f"[stage-android-splash] Generated {count} branded ink-pine Android splash PNGs.")


if __name__ == "__main__":
    main()
