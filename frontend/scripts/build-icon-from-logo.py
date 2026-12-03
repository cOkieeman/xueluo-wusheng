"""
Builds studio-grade multi-resolution desktop & mobile icons for 《哀鸿 · 雪落无声》
from `frontend/electron/logo-source.jpg`:
  - frontend/electron/icon.png (512x512 RGBA rounded-squircle badge)
  - frontend/electron/icon.ico (multi-size Windows ICO: 16..256px)
  - frontend/public/icon.png   (256x256 RGBA favicon)
"""
from pathlib import Path
from PIL import Image, ImageDraw, ImageChops

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "electron" / "logo-source.jpg"
OUT_PNG = ROOT / "electron" / "icon.png"
OUT_ICO = ROOT / "electron" / "icon.ico"
OUT_FAV = ROOT / "public" / "icon.png"


def make_badge(size: int) -> Image.Image:
    # 4x supersample mask for razor-sharp rounded corners & antique brass border
    ss = size * 2
    src = Image.open(SRC).convert("RGBA")

    # Detect non-white artwork bounding box so the chibi fills the icon boldly
    white_bg = Image.new("RGBA", src.size, (255, 255, 255, 255))
    diff = ImageChops.difference(src, white_bg).convert("L")
    # Threshold faint JPG compression artifacts around pure white
    mask_nonzero = diff.point(lambda p: 255 if p > 14 else 0)
    bbox = mask_nonzero.getbbox()
    if bbox:
        # Add slight balanced padding around detected subject
        x0, y0, x1, y1 = bbox
        bw, bh = x1 - x0, y1 - y0
        side = max(bw, bh)
        cx, cy = (x0 + x1) / 2, (y0 + y1) / 2
        pad = side * 0.06
        half = side / 2 + pad
        crop_box = (
            max(0, int(round(cx - half))),
            max(0, int(round(cy - half))),
            min(src.width, int(round(cx + half))),
            min(src.height, int(round(cy + half))),
        )
        subject = src.crop(crop_box)
    else:
        subject = src

    # Softly tint near-white canvas pixels toward warm Xuan-paper (#FBF8F1) so edges feel cohesive
    px = subject.load()
    sw, sh = subject.size
    for y in range(sh):
        for x in range(sw):
            r, g, b, a = px[x, y]
            if r >= 244 and g >= 244 and b >= 244:
                px[x, y] = (251, 248, 241, a)

    canvas = Image.new("RGBA", (ss, ss), (0, 0, 0, 0))
    margin = int(ss * 0.03)
    radius = int(ss * 0.21)

    # Rounded-squircle warm Xuan-paper backing
    bg_layer = Image.new("RGBA", (ss, ss), (251, 248, 241, 255))
    inner_margin = int(ss * 0.065)
    target_box = ss - inner_margin * 2
    fitted = subject.copy()
    fitted.thumbnail((target_box, target_box), Image.Resampling.LANCZOS)
    ox = (ss - fitted.width) // 2
    oy = (ss - fitted.height) // 2 + int(ss * 0.01)
    bg_layer.alpha_composite(fitted, (ox, oy))

    # Apply smooth rounded-rectangle alpha mask
    clip_mask = Image.new("L", (ss, ss), 0)
    draw_mask = ImageDraw.Draw(clip_mask)
    draw_mask.rounded_rectangle(
        [margin, margin, ss - margin - 1, ss - margin - 1],
        radius=radius,
        fill=255,
    )
    canvas.paste(bg_layer, (0, 0), clip_mask)

    # Subtle antique-brass hairline rim (#B49257) echoing 《雪落无声》 aesthetic
    rim = ImageDraw.Draw(canvas)
    stroke_w = max(2, int(ss * 0.014))
    rim.rounded_rectangle(
        [margin + stroke_w // 2, margin + stroke_w // 2, ss - margin - stroke_w // 2 - 1, ss - margin - stroke_w // 2 - 1],
        radius=max(4, radius - stroke_w // 2),
        outline=(180, 146, 87, 215),
        width=stroke_w,
    )

    return canvas.resize((size, size), Image.Resampling.LANCZOS)


def main() -> None:
    if not SRC.exists():
        raise SystemExit(f"Missing logo source: {SRC}")

    icon_512 = make_badge(512)
    icon_512.save(OUT_PNG, format="PNG", optimize=True)

    icon_256 = make_badge(256)
    OUT_FAV.parent.mkdir(parents=True, exist_ok=True)
    icon_256.save(OUT_FAV, format="PNG", optimize=True)

    # Save crisp multi-size ICO for Windows Explorer, Taskbar, Alt+Tab & Start Menu
    ico_sizes = [(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)]
    icon_512.save(OUT_ICO, format="ICO", sizes=ico_sizes)
    print(f"[icon] built {OUT_PNG} ({OUT_PNG.stat().st_size} B), {OUT_ICO} ({OUT_ICO.stat().st_size} B), {OUT_FAV}")


if __name__ == "__main__":
    main()
