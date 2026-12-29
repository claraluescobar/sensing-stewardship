#!/usr/bin/env python3
"""Export existing verified composites without reclassification or interpolation.

The full study-area PNGs remain untouched. The focused sequence is a pixel-exact
crop of every monthly frame on the same projected grid. MP4 is an editorial
preview: held monthly images, never synthetic in-between satellite observations.
"""
from __future__ import annotations

import json
import subprocess
import tempfile
from calendar import monthrange
from datetime import datetime, timezone
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[2]
SATELLITE = ROOT / "public/projects/amphibious-territories/satellite"
# Reviewed against the pipeline's September framing preview and March image.
# (left, top, right, bottom) on the fixed 1000 x 922 EPSG:32719 grid.
LAKES_CROP = (435, 345, 705, 655)
VARIANTS = ("rgb", "mono", "water")
WATER = (42, 104, 118)
LAND = (188, 184, 170)


def main() -> None:
    manifest = json.loads((SATELLITE / "metadata/manifest.json").read_text())
    grid = manifest["study_area"]["grid"]
    frames = sorted(manifest["frames"], key=lambda f: f["month"])
    x0, y0, x1, y1 = LAKES_CROP
    assert (grid["width_px"], grid["height_px"]) == (1000, 922), "Crop needs review for a different grid."
    a, _, c, _, e, f = grid["affine_transform"]
    exported = []
    preview_dir = SATELLITE / "previews"
    preview_dir.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="am-satellite-") as work:
        workdir = Path(work)
        concat = []
        for index, item in enumerate(frames):
            year, month = (int(value) for value in item["month"].split("-"))
            result = {
                "month": item["month"],
                "compositing_period": [f'{item["month"]}-01', f'{item["month"]}-{monthrange(year, month)[1]:02d}'],
                "dates_used_in_composite": item["dates_used_in_composite"],
                "source_status": item["status"],
                "whole_scene_valid_pixel_fraction": item.get("valid_pixel_fraction"),
                "files": {},
            }
            if item["status"] == "available":
                for variant in VARIANTS:
                    src = SATELLITE / item["files"][variant]
                    image = Image.open(src).convert("RGB")
                    assert image.size == (1000, 922), f"Unexpected size: {src}"
                    cropped = image.crop(LAKES_CROP)
                    dest = SATELLITE / "sequences/lakes" / variant / f'{item["month"]}.png'
                    dest.parent.mkdir(parents=True, exist_ok=True)
                    cropped.save(dest, optimize=True)
                    result["files"][variant] = str(dest.relative_to(SATELLITE))
                    if variant == "water":
                        pixels = np.asarray(cropped)
                        observed_water = np.all(pixels == WATER, axis=-1)
                        observed_land = np.all(pixels == LAND, axis=-1)
                        valid = int(np.count_nonzero(observed_water | observed_land))
                        result["crop_valid_pixel_fraction"] = round(valid / (pixels.shape[0] * pixels.shape[1]), 4)
                        result["classified_open_water_fraction_of_valid"] = round(
                            int(np.count_nonzero(observed_water)) / valid, 4
                        ) if valid else None
                        result["classification_note"] = (
                            "NDWI > 0 on monthly median reflectance; observed open water only. "
                            "Missing pixels are hatched, never classified as land or water."
                        )
                # Preview has an editorial 2x nearest-neighbour display ONLY; the
                # original and crop PNGs remain at native resolution and scale.
                rgb = Image.open(SATELLITE / result["files"]["rgb"]).convert("RGB")
                display = Image.new("RGB", (540, 710), (3, 5, 4))
                display.paste(rgb.resize((540, 620), Image.Resampling.NEAREST), (0, 0))
                draw = ImageDraw.Draw(display)
                font = ImageFont.load_default(size=13)
                dates = item["dates_used_in_composite"]
                draw.text((12, 628), f'{item["label"]} · Yahuarcaca lakes', fill="#e7e8e0", font=font)
                for line, start_at in enumerate(range(0, len(dates), 4)):
                    draw.text((12, 650 + 20 * line), f'Acquired: {", ".join(dates[start_at:start_at + 4])}'
                              if line == 0 else ", ".join(dates[start_at:start_at + 4]),
                              fill="#a5aca0", font=font)
                preview = workdir / f"{index:02d}.png"
                display.save(preview)
                concat.extend((f"file '{preview}'", "duration 2"))
            exported.append(result)
        if concat:
            concat.append(concat[-2])  # honour the last frame's duration
            source_list = workdir / "frames.txt"
            source_list.write_text("\n".join(concat) + "\n")
            subprocess.run([
                "ffmpeg", "-hide_banner", "-loglevel", "error", "-y",
                "-f", "concat", "-safe", "0", "-i", str(source_list),
                "-vf", "fps=24,format=yuv420p", "-c:v", "libx264",
                "-crf", "19", "-movflags", "+faststart", "-an",
                "-t", str(sum(frame["status"] == "available" for frame in frames) * 2),
                str(preview_dir / "yahuarcaca-lakes-2025-2026.mp4"),
            ], check=True)
    output = {
        "schema": "sensing-stewardship.satellite.export.v1",
        "generated_at_utc": datetime.now(timezone.utc).isoformat(),
        "source_manifest": "metadata/manifest.json",
        "date_range": [frames[0]["month"], frames[-1]["month"]],
        "crop_pixel_bounds_on_source_grid": list(LAKES_CROP),
        "crop_dimensions_px": [x1 - x0, y1 - y0],
        "crs": grid["crs"],
        "source_resolution_m": grid["resolution_m"],
        "crop_affine_transform": [a, 0, c + a * x0, 0, e, f + e * y0],
        "crop_bounds_utm": {
            "left": c + a * x0, "right": c + a * x1,
            "top": f + e * y0, "bottom": f + e * y1,
        },
        "framing_note": (
            "All variants and months use the same pixel crop of the original grid. "
            "PNG data are not resampled. The MP4 is a 2x nearest-neighbour editorial "
            "display of 12 held monthly composites (2 seconds each); no new "
            "observations or between-month imagery have been generated."
        ),
        "comparison_note": (
            "March has much better observed coverage than April in the lake crop. "
            "Compare March and September, not April against September alone; "
            "different acquisition dates, cloud gaps, turbid water, submerged "
            "vegetation and 30-m preview pixels limit inference about flood extent."
        ),
        "preview_mp4": "previews/yahuarcaca-lakes-2025-2026.mp4",
        "frames": exported,
    }
    path = SATELLITE / "metadata/export.json"
    path.write_text(json.dumps(output, indent=2, ensure_ascii=False) + "\n")
    print(path)
    for frame in exported:
        print(frame["month"], frame.get("crop_valid_pixel_fraction"), frame.get("classified_open_water_fraction_of_valid"))


if __name__ == "__main__":
    main()
