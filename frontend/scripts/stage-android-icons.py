"""Generate Android legacy + adaptive launcher mipmap icons from frontend/electron/icon.png."""
from __future__ import annotations

from pathlib import Path
from PIL import Image

FRONTEND_ROOT = Path(__file__).resolve().parent.parent
SRC_ICON = FRONTEND_ROOT / "electron" / "icon.png"
RES_DIR = FRONTEND_ROOT / "android" / "app" / "src" / "main" / "res"

LEGACY_SIZES = {
    "mipmap-mdpi": 48,
    "mipmap-hdpi": 72,
    "mipmap-xhdpi": 96,
    "mipmap-xxhdpi": 144,
    "mipmap-xxxhdpi": 192,
}

FOREGROUND_SIZES = {
    "mipmap-mdpi": 108,
    "mipmap-hdpi": 162,
    "mipmap-xhdpi": 216,
    "mipmap-xxhdpi": 324,
    "mipmap-xxxhdpi": 432,
}


def main() -> None:
    if not SRC_ICON.exists() or not RES_DIR.exists():
        print("[stage-android-icons] Skipped (missing icon or android res dir).")
        return

    with Image.open(SRC_ICON).convert("RGBA") as src:
        # 1. Legacy & round launcher icons
        for folder, size in LEGACY_SIZES.items():
            out_dir = RES_DIR / folder
            out_dir.mkdir(parents=True, exist_ok=True)
            resized = src.resize((size, size), Image.Resampling.LANCZOS)
            resized.save(out_dir / "ic_launcher.png", "PNG")
            resized.save(out_dir / "ic_launcher_round.png", "PNG")

        # 2. Adaptive icon foreground (safe-zone padded 72% inside 108dp canvas so circle/squircle masks never clip)
        for folder, canvas_size in FOREGROUND_SIZES.items():
            out_dir = RES_DIR / folder
            out_dir.mkdir(parents=True, exist_ok=True)
            inner_size = int(round(canvas_size * 0.72))
            fg = Image.new("RGBA", (canvas_size, canvas_size), (0, 0, 0, 0))
            resized = src.resize((inner_size, inner_size), Image.Resampling.LANCZOS)
            offset = (canvas_size - inner_size) // 2
            fg.paste(resized, (offset, offset), resized)
            fg.save(out_dir / "ic_launcher_foreground.png", "PNG")

    # 3. Match adaptive icon background color to 《雪落无声》 Ink-Pine (#15231B)
    bg_xml = RES_DIR / "values" / "ic_launcher_background.xml"
    if bg_xml.parent.exists():
        bg_xml.write_text(
            '<?xml version="1.0" encoding="utf-8"?>\n'
            "<resources>\n"
            '    <color name="ic_launcher_background">#15231B</color>\n'
            "</resources>\n",
            encoding="utf-8",
        )

    print(f"[stage-android-icons] Generated all mipmap legacy & adaptive icons from {SRC_ICON.name}")


if __name__ == "__main__":
    main()
