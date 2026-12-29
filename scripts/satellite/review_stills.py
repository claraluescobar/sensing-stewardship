#!/usr/bin/env python3
"""Editorial comparison stills from existing, unmodified Sentinel-2 PNG composites.

Review only: no reprocessing, interpolation, full sequences, or video export.
All imagery is enlarged for layout, not presented as higher native resolution.
"""
from __future__ import annotations

import json
from datetime import date
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[2]
SOURCE = ROOT / "public/projects/amphibious-territories/satellite"
DEST = ROOT / "assets/amphibious-source/satellite-export/review"
FRAMINGS = {
    "regional": (160, 130, 880, 840),  # Amazon River, Leticia, Yahuarcaca
    "lakes": (435, 345, 705, 655),  # reviewed lake-system crop
}
STYLES = {
    "rgb": "Natural colour",
    "mono": "Silver monochrome",
    "water": "Classified open water",
}
# Compare the observed maximum/minimum among lake-crop months with >=95%
# valid coverage; a separate March/September reference was exported earlier.
MONTHS = ("2026-03", "2026-10")
WATER = (42, 104, 118)
LAND = (188, 184, 170)
BG = (7, 11, 12)
WHITE = (226, 233, 226)
MUTED = (155, 171, 167)


def font(size: int) -> ImageFont.FreeTypeFont:
    for path in (
        "/System/Library/Fonts/Supplemental/Arial.ttf",
        "/System/Library/Fonts/Helvetica.ttc",
        "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
    ):
        try:
            return ImageFont.truetype(path, size)
        except OSError:
            pass
    return ImageFont.load_default(size=size)


def metrics(image: Image.Image, metres_x: float, metres_y: float) -> dict[str, float]:
    pixels = np.asarray(image)
    water = np.all(pixels == WATER, axis=-1)
    land = np.all(pixels == LAND, axis=-1)
    valid = water | land
    return {
        "valid_pct": round(100 * valid.mean(), 2),
        "open_water_km2_observed": round(water.sum() * metres_x * metres_y / 1e6, 3),
        "open_water_pct_of_valid": round(100 * water.sum() / valid.sum(), 2) if valid.any() else 0,
    }


def comparison(
    framing: str, bounds: tuple[int, int, int, int], style: str,
    frames: dict[str, dict], xres: float, yres: float,
) -> dict[str, dict]:
    canvas = Image.new("RGB", (1920, 1080), BG)
    draw = ImageDraw.Draw(canvas)
    draw.text((88, 46), "YAHUARCACA  /  OBSERVED SEASONAL CONTRAST", font=font(22), fill=MUTED)
    draw.text((88, 84), f"{STYLES[style]}  ·  {framing.capitalize()} framing", font=font(39), fill=WHITE)
    results = {}
    for index, month in enumerate(MONTHS):
        base_x = 88 + index * 884
        image = Image.open(SOURCE / f"sequences/{style}/{month}.png").convert("RGB")
        crop = image.crop(bounds)
        water = Image.open(SOURCE / f"sequences/water/{month}.png").convert("RGB").crop(bounds)
        results[month] = metrics(water, xres, yres)
        frame = frames[month]
        label = date.fromisoformat(f"{month}-01").strftime("%B %Y").upper()
        draw.text((base_x, 158), label, font=font(28), fill=WHITE)
        draw.text((base_x, 198), f"Valid coverage {results[month]['valid_pct']:.1f}%"
                  f"  ·  observed open water {results[month]['open_water_km2_observed']:.2f} km²",
                  font=font(20), fill=MUTED)
        scale = min(832 / crop.width, 665 / crop.height)
        display_size = (round(crop.width * scale), round(crop.height * scale))
        # Nearest-neighbour preserves the original observed pixels, without inventing detail.
        display = crop.resize(display_size, Image.Resampling.NEAREST)
        x = base_x + (832 - display.width) // 2
        y = 242 + (665 - display.height) // 2
        canvas.paste(display, (x, y))
        draw.rectangle((x - 1, y - 1, x + display.width, y + display.height), outline=(70, 82, 78))
        bar_km = 2 if framing == "lakes" else 5
        bar_px = round(bar_km * 1000 / xres * scale)
        by = y + display.height - 32
        draw.rectangle((x + 22, by - 12, x + bar_px + 44, by + 20), fill=(7, 11, 12))
        draw.line((x + 33, by + 8, x + 33 + bar_px, by + 8), fill=WHITE, width=3)
        draw.text((x + 36, by - 12), f"{bar_km} km", font=font(15), fill=WHITE)
        dates = frame["dates_used_in_composite"]
        draw.text((base_x, 923), f"Acquired {', '.join(dates[:4])}", font=font(16), fill=MUTED)
        if len(dates) > 4:
            draw.text((base_x, 947), ", ".join(dates[4:]), font=font(16), fill=MUTED)
    draw.text((88, 1008), "Sentinel-2 L2A · EPSG:32719 · ~30 m/source pixel · fixed crop and grade · north up",
              font=font(19), fill=WHITE)
    draw.text((88, 1036), "Modified Copernicus Sentinel data · missing = unobserved · open water ≠ canopy flooding or depth",
              font=font(17), fill=MUTED)
    if style == "water":
        for i, (label, color) in enumerate((
            ("OPEN WATER", WATER), ("LAND", LAND), ("MISSING", (48, 54, 58))
        )):
            xx = 1130 + i * 245
            draw.rectangle((xx, 1004, xx + 18, 1022), fill=color)
            draw.text((xx + 24, 1004), label, font=font(15), fill=WHITE)
    name = f"{framing}-{style}-march-vs-october.png"
    canvas.save(DEST / name, optimize=True)
    return results


def gap_example(frames: dict[str, dict]) -> None:
    canvas = Image.new("RGB", (1920, 1080), BG)
    draw = ImageDraw.Draw(canvas)
    draw.text((88, 50), "COVERAGE CAUTION  /  APRIL 2026", font=font(24), fill=MUTED)
    draw.text((88, 95), "No observation is not dry land", font=font(42), fill=WHITE)
    for index, month in enumerate(("2026-03", "2026-04")):
        base_x = 100 + index * 920
        image = Image.open(SOURCE / f"sequences/water/{month}.png").convert("RGB").crop(FRAMINGS["lakes"])
        m = metrics(image, 30.003269, 30.016564)
        shown = image.resize((634, 728), Image.Resampling.NEAREST)
        canvas.paste(shown, (base_x + 130, 204))
        draw.text((base_x + 130, 156), f"{month} · {m['valid_pct']:.1f}% observed", font=font(27), fill=WHITE)
    draw.text((90, 969), "April's dark hatch is cloud/shadow/nodata masked or otherwise unobserved.",
              font=font(21), fill=WHITE)
    draw.text((90, 1012), "Do not interpret April's smaller detected area as evidence of drying.",
              font=font(21), fill=MUTED)
    canvas.save(DEST / "coverage-caution-march-vs-april.png", optimize=True)


def main() -> None:
    DEST.mkdir(parents=True, exist_ok=True)
    manifest = json.loads((SOURCE / "metadata/manifest.json").read_text())
    frames = {frame["month"]: frame for frame in manifest["frames"]}
    xres, yres = manifest["study_area"]["grid"]["resolution_m"]
    results = {}
    for framing, bounds in FRAMINGS.items():
        for style in STYLES:
            results[f"{framing}-{style}"] = comparison(framing, bounds, style, frames, xres, yres)
    gap_example(frames)
    metadata = {
        "review_only": True,
        "native_resolution_m": [xres, yres],
        "projection": "EPSG:32719",
        "crop_bounds_source_pixels": FRAMINGS,
        "comparison_metrics": results,
        "note": "Observed open water is NDWI>0 on SCL-masked monthly median; includes river where framed. "
                "Area is counted only where observed; cannot infer flooded forest or water depth. "
                "1920x1080 stills enlarge original ~30 m pixels using nearest-neighbour, not new measurements.",
    }
    (DEST / "review.json").write_text(json.dumps(metadata, indent=2) + "\n")
    print(DEST)
    for name, values in results.items():
        if name.endswith("-water"):
            print(name, values)


if __name__ == "__main__":
    main()
