"""Convert technical demo/CG PNG copies in frontend/public/media/v0.1 to WebP and update manifest."""
from __future__ import annotations

import json
from pathlib import Path
from PIL import Image

MEDIA_DIR = Path(__file__).resolve().parent.parent / "public" / "media" / "v0.1"
MANIFEST_PATH = MEDIA_DIR / "manifest.demo.json"


def main() -> None:
    manifest = json.loads(MANIFEST_PATH.read_text(encoding="utf-8"))
    assets = manifest.get("assets", {})
    total_before = 0
    total_after = 0
    converted = 0

    for asset_id, entry in assets.items():
        url = entry.get("url", "")
        if not url.endswith(".png"):
            continue
        png_name = Path(url).name
        png_path = MEDIA_DIR / png_name
        if not png_path.exists():
            continue

        webp_name = f"{Path(png_name).stem}.webp"
        webp_path = MEDIA_DIR / webp_name

        before_size = png_path.stat().st_size
        total_before += before_size

        with Image.open(png_path) as img:
            kind = entry.get("kind", "")
            # Preserve exact RGBA transparency for character sprites; crisp q=90 for backgrounds & CGs
            if kind == "character_sprite":
                if img.mode not in ("RGBA", "RGB"):
                    img = img.convert("RGBA")
                img.save(webp_path, "WEBP", quality=90, method=6, exact=True)
            else:
                if img.mode == "RGBA":
                    img = img.convert("RGB")
                img.save(webp_path, "WEBP", quality=90, method=6)

            # Verify output readability and dimensions match
            with Image.open(webp_path) as check:
                assert check.size == img.size, f"Size mismatch for {asset_id}: {check.size} != {img.size}"
                if kind == "character_sprite":
                    assert check.mode in ("RGBA", "LA"), f"Lost alpha for {asset_id}: {check.mode}"

        after_size = webp_path.stat().st_size
        total_after += after_size
        entry["url"] = f"./media/v0.1/{webp_name}"
        png_path.unlink()
        converted += 1
        print(f"  {asset_id}: {before_size/1024:.0f} KB -> {after_size/1024:.0f} KB ({(1 - after_size/before_size)*100:.1f}% saved)")

    MANIFEST_PATH.write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    if total_before > 0:
        print(
            f"\nConverted {converted} assets: {total_before/1024/1024:.2f} MB -> "
            f"{total_after/1024/1024:.2f} MB ({(1 - total_after/total_before)*100:.1f}% reduction)"
        )
    else:
        print("No PNG assets pending conversion.")


if __name__ == "__main__":
    main()
