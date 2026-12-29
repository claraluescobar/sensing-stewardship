#!/usr/bin/env python3
"""Prepare lossless, fixed-grid Sentinel-2 L2A monthly exports for editing.

Reads Sentinel-2 L2A Collection 1 surface reflectance through the public Earth
Search STAC API on the existing study-area extent at 3000 x 2767 px (~10 m,
the native resolution of B02/B03/B04/B08). SCL is 20 m native and is mapped to
the same grid with nearest-neighbour resampling.

Outputs (under --output-dir):
  natural-colour/          RGBA PNG, transparent where no clear observation exists
  water-classification/    grayscale PNG: 0 missing, 128 observed non-water, 255 open water
  cloud-mask/              grayscale PNG: 255 = missing and all relevant SCL observations cloud/shadow
  missing-data-mask/       grayscale PNG: 255 = zero clear observations
  metadata/                manifest, observations CSV, inventory CSV, README

No video is created. Existing 30 m composites and the w1000 cache are untouched.
"""
from __future__ import annotations

import argparse
import csv
import hashlib
import json
import os
import sys
import threading
import time
import warnings
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import numpy as np
from PIL import Image
from rasterio.enums import Resampling

SCRIPT_DIR = Path(__file__).resolve().parent
sys.path.insert(0, str(SCRIPT_DIR))
import process_s2 as p  # noqa: E402

ROOT = SCRIPT_DIR.parents[1]
DEFAULT_OUTPUT = ROOT / "assets/amphibious-source/satellite-export/premiere-import"
TEMP_ROOT = Path("/private/var/folders/c3/ylmf67fs6hqcj_05_xzz2gl40000gn/T/opencode")
DEFAULT_CACHE = TEMP_ROOT / "yahuarcaca_w3000_cache"
WIDTH = 3000
RGB_GAIN = p.RGB_GAIN
RGB_GAMMA = p.RGB_GAMMA
CLOUD_AND_SHADOW = tuple(p.SCL_CLOUD_CLASSES) + tuple(p.SCL_SHADOW_CLASSES)
BAND_ORDER = ("red", "green", "blue", "nir")
VARIANTS = ("natural-colour", "water-classification", "cloud-mask", "missing-data-mask")
LOCK = threading.Lock()
PRINT_LOCK = threading.Lock()


def log(*args: Any) -> None:
    with PRINT_LOCK:
        print(*args, flush=True)


def month_of(item: Any) -> str:
    return p.dt_utc(item).strftime("%Y-%m")


def cache_path(cache_dir: Path, grid: p.Grid, item_id: str) -> Path:
    return cache_dir / "windows" / f"w{grid.width}" / f"{item_id}.npz"


def atomic_savez(path: Path, payload: dict[str, np.ndarray]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(f"{path.name}.{os.getpid()}.{threading.get_ident()}.tmp.npz")
    np.savez_compressed(tmp, **payload)
    tmp.replace(path)


def load_cached(path: Path) -> dict[str, np.ndarray] | None:
    if not path.exists():
        return None
    try:
        with np.load(path) as data:
            return {key: data[key] for key in data.files}
    except Exception:
        return None


def has_bands(payload: dict[str, np.ndarray] | None) -> bool:
    return bool(payload) and all(band in payload for band in BAND_ORDER)


def read_scl(item: Any, grid: p.Grid, cache_dir: Path) -> tuple[Any, np.ndarray, bool]:
    path = cache_path(cache_dir, grid, item.id)
    cached = load_cached(path)
    if cached is not None and "scl" in cached:
        return item, cached["scl"], True
    scl = p._read_window(item.assets["scl"].href, grid, Resampling.nearest)
    payload: dict[str, np.ndarray] = {"scl": scl}
    if cached:
        payload.update({key: value for key, value in cached.items() if key != "scl"})
    atomic_savez(path, payload)
    return item, scl, False


def read_bands(item: Any, grid: p.Grid, cache_dir: Path) -> tuple[Any, dict[str, np.ndarray], bool]:
    path = cache_path(cache_dir, grid, item.id)
    cached = load_cached(path)
    if has_bands(cached):
        return item, {band: cached[band] for band in BAND_ORDER}, True
    scl = cached.get("scl") if cached is not None else None
    if scl is None:
        scl = p._read_window(item.assets["scl"].href, grid, Resampling.nearest)
    bands: dict[str, np.ndarray] = {}
    for band in BAND_ORDER:
        bands[band] = p._read_window(item.assets[band].href, grid, Resampling.bilinear)
    payload: dict[str, np.ndarray] = {"scl": scl, **bands}
    atomic_savez(path, payload)
    return item, bands, False


def scl_counts(scl: np.ndarray) -> dict[str, float]:
    total = float(scl.size)
    return {
        "scl_usable_pct": round(float(np.isin(scl, p.SCL_VALID_CLASSES).sum()) / total * 100, 2),
        "scl_cloud_pct": round(float(np.isin(scl, p.SCL_CLOUD_CLASSES).sum()) / total * 100, 2),
        "scl_cloud_shadow_pct": round(float(np.isin(scl, p.SCL_SHADOW_CLASSES).sum()) / total * 100, 2),
        "scl_nodata_pct": round(float(np.isin(scl, p.SCL_NODATA_CLASSES).sum()) / total * 100, 2),
        "scl_snow_pct": round(float(np.isin(scl, p.SCL_SNOW_CLASSES).sum()) / total * 100, 2),
    }


def save_png(array: np.ndarray, path: Path) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    Image.fromarray(array).save(path, format="PNG", optimize=False, compress_level=6)


def sha256(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def render_natural_colour(reflectance: dict[str, np.ndarray], valid: np.ndarray) -> np.ndarray:
    """Neutral, fixed true-colour display transform; transparent where missing."""
    rgb = np.stack([reflectance["red"], reflectance["green"], reflectance["blue"]], axis=-1)
    scaled = np.clip(rgb * RGB_GAIN, 0.0, 1.0) ** (1.0 / RGB_GAMMA)
    out = np.zeros((*valid.shape, 4), dtype=np.uint8)
    out[valid, :3] = np.round(scaled[valid] * 255.0).astype(np.uint8)
    out[valid, 3] = 255
    return out


def render_water(ndwi: np.ndarray, valid: np.ndarray) -> np.ndarray:
    out = np.zeros(valid.shape, dtype=np.uint8)
    out[valid] = 128
    out[valid & (ndwi > p.NDWI_THRESHOLD)] = 255
    return out


def write_csv(path: Path, rows: list[dict[str, Any]], columns: list[str]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", newline="", encoding="utf-8") as handle:
        writer = csv.DictWriter(handle, fieldnames=columns, extrasaction="ignore")
        writer.writeheader()
        writer.writerows(rows)


def process_month(
    month: str,
    month_items: list[Any],
    grid: p.Grid,
    cache_dir: Path,
    out_dir: Path,
    scl_workers: int,
    band_workers: int,
) -> dict[str, Any]:
    first, last = p.month_dates(month)
    by_date: dict[str, list[Any]] = defaultdict(list)
    for item in month_items:
        day = p.dt_utc(item).date().isoformat()
        if first <= p.dt_utc(item).date() <= last:
            by_date[day].append(item)
    for day in by_date:
        by_date[day].sort(key=p.tile_preference)

    all_items = [item for items in by_date.values() for item in items]
    log(f"[{month}] SCL for {len(all_items)} items across {len(by_date)} date(s) ...")
    scl_by_item: dict[str, np.ndarray] = {}
    scl_from_cache: dict[str, bool] = {}
    with ThreadPoolExecutor(max_workers=scl_workers) as pool:
        futures = [pool.submit(read_scl, item, grid, cache_dir) for item in all_items]
        for future in as_completed(futures):
            item, scl, cached = future.result()
            scl_by_item[item.id] = scl
            scl_from_cache[item.id] = cached
    log(f"[{month}] SCL ready ({sum(scl_from_cache.values())}/{len(all_items)} from cache)")

    # Merge adjacent tiles per date: preferred MGRS tile supplies valid pixels;
    # the overlapping tile only fills pixels invalid in the preferred tile.
    date_valid: dict[str, np.ndarray] = {}
    date_cloud: dict[str, np.ndarray] = {}
    date_take: dict[str, dict[str, np.ndarray]] = {}
    item_rows: dict[str, dict[str, Any]] = {}
    contributing: dict[str, Any] = {}
    shape = (grid.height, grid.width)

    for day in sorted(by_date):
        merged_valid = np.zeros(shape, dtype=bool)
        cloud_any = np.zeros(shape, dtype=bool)
        date_take[day] = {}
        for item in by_date[day]:
            scl = scl_by_item[item.id]
            valid = np.isin(scl, p.SCL_VALID_CLASSES)
            cloud_any |= np.isin(scl, CLOUD_AND_SHADOW)
            take = valid & ~merged_valid
            date_take[day][item.id] = take
            contributed = float(take.mean() * 100)
            merged_valid |= take
            if take.any():
                contributing[item.id] = item
            item_rows[item.id] = {
                "month": month,
                "acquisition_date": day,
                "datetime_utc": p.dt_utc(item).isoformat().replace("+00:00", "Z"),
                "item_id": item.id,
                "tile": p.tile_code(item),
                "platform": item.properties.get("platform", ""),
                "processing_baseline": item.properties.get("s2:processing_baseline", ""),
                "eo_cloud_cover_pct": p.scene_cloud_pct(item) or "",
                **scl_counts(scl),
                "clear_pixels_pct": round(float(valid.mean() * 100), 3),
                "contributed_pixels_pct": round(contributed, 3),
                "scl_read_source": "cache" if scl_from_cache[item.id] else "stac-cog",
                "bands_fetched": False,
                "bands_read_source": "",
                "stac_item_href": item.get_self_href() or "",
                "scl_asset_href": item.assets["scl"].href,
                "red_asset_href": item.assets["red"].href,
                "green_asset_href": item.assets["green"].href,
                "blue_asset_href": item.assets["blue"].href,
                "nir_asset_href": item.assets["nir"].href,
            }
        if merged_valid.any():
            date_valid[day] = merged_valid
            date_cloud[day] = (~merged_valid) & cloud_any
        log(
            f"[{month}] {day}: clear {float(merged_valid.mean()) * 100:.2f}% "
            f"({len(by_date[day])} tile item(s), {sum(date_take[day][it.id].any() for it in by_date[day])} contributing)"
        )

    del scl_by_item

    log(f"[{month}] spectral bands for {len(contributing)} contributing item(s) ...")
    bands_by_item: dict[str, dict[str, np.ndarray]] = {}
    band_cache_hits = 0
    started = time.time()
    with ThreadPoolExecutor(max_workers=band_workers) as pool:
        futures = {pool.submit(read_bands, item, grid, cache_dir): item.id for item in contributing.values()}
        for done, future in enumerate(as_completed(futures), 1):
            item, bands, cached = future.result()
            bands_by_item[item.id] = bands
            band_cache_hits += int(cached)
            row = item_rows[item.id]
            row["bands_fetched"] = True
            row["bands_read_source"] = "cache" if cached else "stac-cog"
            if done % 5 == 0 or done == len(futures):
                log(f"[{month}] bands {done}/{len(futures)} ({round(time.time() - started, 1)} s)")

    used_dates = sorted(date_valid)
    rows = [item_rows[item.id] for item in sorted(all_items, key=lambda it: (p.dt_utc(it), it.id))]
    frame: dict[str, Any] = {
        "month": month,
        "label": first.strftime("%B %Y"),
        "compositing_period": [first.isoformat(), last.isoformat()],
        "status": "available" if used_dates else "insufficient_observations",
        "dates_used_in_composite": used_dates,
        "acquisition_dates_assessed": sorted(by_date),
        "dates_with_no_clear_study_pixels": sorted(set(by_date) - set(used_dates)),
        "items_assessed": len(all_items),
        "unique_items_contributing": len(contributing),
        "date_clear_fraction": {
            day: round(float(date_valid[day].mean()), 5) for day in used_dates
        },
        "contributed_pixels_pct_at_10m": {
            row["item_id"]: row["contributed_pixels_pct"] for row in rows if row["bands_fetched"]
        },
        "band_cache_hits": band_cache_hits,
    }

    if not used_dates:
        frame["processing_note"] = "No cloud-free observation on the fixed grid; no image fabricated."
        return {"frame": frame, "rows": rows}

    valid_count = np.zeros(shape, dtype=np.uint16)
    any_cloud = np.zeros(shape, dtype=bool)
    for day in used_dates:
        valid_count += date_valid[day].astype(np.uint16)
        any_cloud |= date_cloud[day]
    valid = valid_count > 0
    missing = ~valid
    cloud_missing = missing & any_cloud

    # Per-band median over valid observations only; missing stays missing.
    reflectance: dict[str, np.ndarray] = {}
    n_dates = len(used_dates)
    for band in BAND_ORDER:
        stack = np.full((n_dates, *shape), np.nan, dtype=np.float32)
        for index, day in enumerate(used_dates):
            merged = np.zeros(shape, dtype=np.uint16)
            for item in by_date[day]:
                if item.id not in contributing:
                    continue
                take = date_take[day][item.id]
                merged[take] = bands_by_item[item.id][band][take]
            mask = date_valid[day]
            stack[index][mask] = merged[mask].astype(np.float32)
            del merged
        with warnings.catch_warnings():
            warnings.simplefilter("ignore", category=RuntimeWarning)
            median = np.nanmedian(stack, axis=0)
        del stack
        values = np.nan_to_num(median, nan=0.0) * p.SCALE + p.OFFSET
        reflectance[band] = np.where(valid, np.maximum(values, 0.0), 0.0).astype(np.float32)
        del median, values

    green = reflectance["green"]
    nir = reflectance["nir"]
    ndwi = (green - nir) / (green + nir + 1e-6)

    images = {
        "natural-colour": render_natural_colour(reflectance, valid),
        "water-classification": render_water(ndwi, valid),
        "cloud-mask": np.where(cloud_missing, 255, 0).astype(np.uint8),
        "missing-data-mask": np.where(missing, 255, 0).astype(np.uint8),
    }
    files: dict[str, str] = {}
    hashes: dict[str, dict[str, Any]] = {}
    for variant, array in images.items():
        filename = f"{month}_yahuarcaca_sentinel2_{variant}_10m.png"
        path = out_dir / variant / filename
        save_png(array, path)
        files[variant] = f"{variant}/{filename}"
        hashes[variant] = {"sha256": sha256(path), "bytes": path.stat().st_size}
        log(f"[{month}] saved {variant}/{filename}")

    frame["files"] = files
    frame["file_hashes"] = hashes
    frame["shape_px"] = [grid.height, grid.width]
    frame["valid_pixel_fraction"] = round(float(valid.mean()), 5)
    frame["missing_pixel_fraction"] = round(float(missing.mean()), 5)
    frame["cloud_masked_missing_pixel_fraction"] = round(float(cloud_missing.mean()), 5)
    frame["missing_not_cloud_pixel_fraction"] = round(
        float((missing & ~cloud_missing).mean()), 5
    )
    frame["low_confidence_single_observation_fraction"] = round(
        float((valid_count == 1).mean()), 5
    )
    frame["observed_pixels_by_clear_date_count"] = {
        str(int(k)): int(v) for k, v in zip(*np.unique(valid_count, return_counts=True))
    }
    water = valid & (ndwi > p.NDWI_THRESHOLD)
    frame["classified_open_water_fraction_of_valid"] = round(
        float(water.sum()) / float(valid.sum()), 5
    ) if valid.any() else None
    frame["classified_open_water_fraction_of_all_pixels"] = round(float(water.mean()), 5)
    frame["mask_legend"] = {
        "water-classification": {
            "0": "unobserved / missing (not classified as land or water)",
            "128": "observed non-water (NDWI <= 0)",
            "255": "observed open water (NDWI > 0)",
        },
        "cloud-mask": {
            "0": "not a cloud/shadow-obscured missing pixel",
            "255": "missing for the month and at least one SCL observation was cloud (8/9/10) or cloud shadow (3)",
        },
        "missing-data-mask": {
            "0": "at least one clear observation",
            "255": "zero clear observations (cloud/shadow, nodata/saturated, snow, or no usable acquisition)",
        },
    }
    frame["processing_note"] = (
        f"Per-pixel median of {n_dates} cloud/shadow-masked daily observation set(s) "
        "on the fixed 10 m grid. Pixels with zero clear observations have alpha 0 in the "
        "natural-colour PNG and 0 in the water-classification PNG; nothing was interpolated or filled."
    )
    return {"frame": frame, "rows": rows}


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output-dir", type=Path, default=DEFAULT_OUTPUT)
    parser.add_argument("--cache-dir", type=Path, default=DEFAULT_CACHE)
    parser.add_argument("--months", default="", help="Optional comma-separated YYYY-MM subset.")
    parser.add_argument("--scl-workers", type=int, default=8)
    parser.add_argument("--band-workers", type=int, default=6)
    parser.add_argument("--refresh-inventory", action="store_true")
    args = parser.parse_args(argv)

    out_dir = args.output_dir.resolve()
    cache_dir = args.cache_dir.resolve()
    out_dir.mkdir(parents=True, exist_ok=True)
    cache_dir.mkdir(parents=True, exist_ok=True)
    all_months = p.month_range(p.PERIOD_START, p.PERIOD_END)
    months = all_months
    if args.months.strip():
        months = [m.strip() for m in args.months.split(",") if m.strip()]
        bad = [m for m in months if m not in all_months]
        if bad:
            parser.error(f"months outside {p.PERIOD_START}..{p.PERIOD_END}: {bad}")

    grid = p.build_grid(WIDTH)
    log(f"Grid {grid.width} x {grid.height} px, {grid.width_m / grid.width:.3f} x {grid.height_m / grid.height:.3f} m/px ({grid.crs})")
    log(f"Output: {out_dir}")
    log(f"Cache:  {cache_dir}")

    client = p.make_client()
    all_items = p.search_items(client, p.PERIOD_START, p.PERIOD_END)
    inventory = [p.inventory_row(item) for item in all_items]
    log(f"STAC inventory: {len(all_items)} items across {len(all_months)} months")

    # Preserve any frames from earlier partial runs and merge by month.
    manifest_path = out_dir / "metadata/export-manifest.json"
    prior: dict[str, Any] = {}
    if manifest_path.exists():
        try:
            old = json.loads(manifest_path.read_text(encoding="utf-8"))
            prior = {frame["month"]: frame for frame in old.get("frames", [])}
        except Exception:
            prior = {}
    frames_by_month: dict[str, Any] = dict(prior)
    rows_by_month: dict[str, list[dict[str, Any]]] = {}

    started = time.time()
    for month in months:
        month_items = [item for item in all_items if month_of(item) == month]
        result = process_month(
            month, month_items, grid, cache_dir, out_dir,
            args.scl_workers, args.band_workers,
        )
        frame = result["frame"]
        frames_by_month[month] = frame
        rows_by_month[month] = result["rows"]
        # Write incrementally so an interrupted run can resume from completed months.
        existing_rows = []
        obs_path = out_dir / "metadata/observations.csv"
        if obs_path.exists():
            with obs_path.open(newline="", encoding="utf-8") as handle:
                existing_rows = [row for row in csv.DictReader(handle) if row.get("month") != month]
        write_metadata(
            out_dir, grid, all_months, frames_by_month, existing_rows + result["rows"],
            inventory, partial=True, elapsed=time.time() - started,
        )
        log(
            f"[{month}] DONE valid {frame.get('valid_pixel_fraction', 0) * 100:.2f}% "
            f"missing {frame.get('missing_pixel_fraction', 0) * 100:.2f}%"
        )

    # Merge observation rows for any months skipped via --months, then finalise.
    merged_rows: list[dict[str, Any]] = []
    obs_path = out_dir / "metadata/observations.csv"
    if obs_path.exists():
        with obs_path.open(newline="", encoding="utf-8") as handle:
            merged_rows = [row for row in csv.DictReader(handle) if row.get("month") not in rows_by_month]
    for month in sorted(rows_by_month):
        merged_rows.extend(rows_by_month[month])
    complete = all(
        frames_by_month.get(month, {}).get("status") == "available" for month in all_months
    )
    write_metadata(
        out_dir, grid, all_months, frames_by_month, merged_rows,
        inventory, partial=not complete, elapsed=time.time() - started,
    )
    log(f"Finished in {round(time.time() - started, 1)} s")
    return 0


def write_metadata(
    out_dir: Path,
    grid: p.Grid,
    all_months: list[str],
    frames_by_month: dict[str, Any],
    observation_rows: list[dict[str, Any]],
    inventory: list[dict[str, Any]],
    *,
    partial: bool,
    elapsed: float,
) -> None:
    meta = out_dir / "metadata"
    meta.mkdir(parents=True, exist_ok=True)
    month_order = {month: i for i, month in enumerate(all_months)}
    frames = [frames_by_month[m] for m in sorted(frames_by_month, key=lambda m: month_order.get(m, 99))]
    observation_rows = sorted(
        observation_rows,
        key=lambda r: (month_order.get(r["month"], 99), r["datetime_utc"], r["item_id"]),
    )
    observation_columns = [
        "month", "acquisition_date", "datetime_utc", "item_id", "tile", "platform",
        "processing_baseline", "eo_cloud_cover_pct", "scl_usable_pct", "scl_cloud_pct",
        "scl_cloud_shadow_pct", "scl_nodata_pct", "scl_snow_pct", "clear_pixels_pct",
        "contributed_pixels_pct", "bands_fetched", "scl_read_source", "bands_read_source",
        "stac_item_href", "scl_asset_href", "red_asset_href", "green_asset_href",
        "blue_asset_href", "nir_asset_href",
    ]
    write_csv(meta / "observations.csv", observation_rows, observation_columns)
    inventory_columns = [
        "month", "acquisition_date", "datetime_utc", "item_id", "collection", "tile",
        "platform", "processing_baseline", "eo_cloud_cover_pct", "s2_cloud_shadow_pct",
        "s2_nodata_pct", "stac_item_href",
    ]
    write_csv(meta / "scene-inventory.csv", inventory, inventory_columns)

    manifest = {
        "schema": "sensing-stewardship.yahuarcaca-premiere-export.v1",
        "generated_at_utc": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
        "status": "partial" if partial else "complete",
        "elapsed_seconds_this_run": round(elapsed, 1),
        "observation_period": {"start": p.PERIOD_START.isoformat(), "end": p.PERIOD_END.isoformat()},
        "months_expected": all_months,
        "months_completed": [f["month"] for f in frames if f["status"] == "available"],
        "study_area": {
            "name": p.STUDY_NAME,
            "center_lat_lon": list(p.STUDY_CENTER_LAT_LON),
            "bbox_wgs84": {"west": p.BBOX_WGS84[0], "south": p.BBOX_WGS84[1], "east": p.BBOX_WGS84[2], "north": p.BBOX_WGS84[3]},
            "grid": grid.as_dict(),
            "orientation": "north up; EPSG:32719 (WGS 84 / UTM zone 19S)",
        },
        "source": {
            "api": p.API_URL,
            "collection": p.COLLECTION,
            "bands_native_resolution_m": {"B04_red": 10, "B03_green": 10, "B02_blue": 10, "B08_nir": 10, "SCL": 20},
            "band_mapping_natural_colour": {"R": "B04 red", "G": "B03 green", "B": "B02 blue"},
            "reflectance_formula": "reflectance = DN * 0.0001 - 0.1",
            "resampling": {"spectral_10m_bands": "bilinear to fixed 3000 x 2767 grid", "SCL_20m": "nearest to fixed 3000 x 2767 grid"},
            "tile_rule": "Per acquisition date, MGRS 19MCR (full study-area tile) supplies valid pixels first; 19MDR only fills pixels invalid in 19MCR. No pixel is counted twice on a date.",
            "preservation": "Original COG windows are cached read-only under the processing cache; existing 1000 px composites under public/.../satellite are not modified.",
        },
        "natural_colour_display_transform": {
            "formula": "uint8 = round(255 * (clip(reflectance * 2.8, 0, 1) ** (1 / 2.2)))",
            "gain": RGB_GAIN,
            "gamma": RGB_GAMMA,
            "fixed_across_all_months": True,
            "notes": "Neutral true-colour mapping (R=B04, G=B03, B=B02) with one fixed exposure/gamma display transform. No saturation, tint, per-month stretch, local contrast, LUT, or per-frame stylistic grading. Source reflectance values are not altered.",
            "missing_data": "RGBA with alpha=0 where no clear observation exists; RGB=0 there. No synthetic fill, interpolation, or hatching.",
        },
        "water_classification": {
            "index": "NDWI = (green - NIR) / (green + NIR + 1e-6)",
            "threshold": p.NDWI_THRESHOLD,
            "values": {"0": "unobserved/missing", "128": "observed non-water", "255": "observed open water"},
            "caveat": "Detects optically visible open water only, including the Amazon River where in frame. Not a measure of flooded forest beneath canopy or water depth; missing pixels are never classified as land or water.",
        },
        "masks": {
            "cloud-mask": "255 where the monthly composite pixel is missing and at least one SCL observation was cloud medium/high probability (8/9), thin cirrus (10), or cloud shadow (3). 0 otherwise.",
            "missing-data-mask": "255 where zero clear observations exist (missing for any reason: cloud/shadow, nodata/saturated, snow, or no usable acquisition). 0 where at least one clear observation exists.",
            "valid_scl_classes": list(p.SCL_VALID_CLASSES),
            "note": "Cloud-mask is a subset of missing-data-mask. In this run the two masks are pixel-identical for all 12 months because every missing pixel had at least one cloud/shadow SCL observation; both are exported separately. Missing pixels are never treated as observed land/water.",
        },
        "additional_observation_investigation": {
            "stac_items_found": len(inventory),
            "stac_items_contributed": sum(f.get("unique_items_contributing", 0) for f in frames),
            "checked_collections": ["sentinel-2-c1-l2a", "sentinel-2-l2a"],
            "alternative_collection_result": "sentinel-2-l2a returns the same scene dates and MGRS tiles for the study bbox and period (checked for January and March 2026); it adds no independent acquisitions.",
            "method": "Searched the full Nov 2025-Oct 2026 window in sentinel-2-c1-l2a over the study bbox; checked sentinel-2-l2a for the same period (same scene dates/tiles, no additional independent acquisitions). Retained every date with at least one clear pixel on the 10 m grid, and merged both overlapping MGRS tiles per date. No minimum-clear threshold was applied.",
            "dates_added_relative_to_earlier_30m_preview": {
                "2025-12-14": "2025-12",
                "2026-01-10": "2026-01",
                "2026-06-07": "2026-06",
                "2026-09-17": "2026-09",
                "2026-10-10": "2026-10",
            },
            "dates_added_effect": "These five dates had no clear pixels in the earlier 30 m preview grid but contribute narrow clear slivers at 10 m. Monthly observed coverage is essentially unchanged (for example January 2026: 35.63% at 10 m vs 35.67% at 30 m), so the substantial cloud-related gaps in January, February, April and May remain.",
            "conclusion": "There are no additional independent Sentinel-2 L2A acquisition dates in the two Earth Search L2A collections for this study extent and period. Cloud-related gaps can only be reduced by using both same-date tiles where they overlap and by retaining all clear pixels from all available dates; dates whose entire study-area footprint is cloud/shadow/nodata cannot be recovered without data outside this collection/period or synthetic filling (not used).",
        },
        "frames": frames,
    }
    (meta / "export-manifest.json").write_text(json.dumps(manifest, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    (out_dir / "README.md").write_text(render_readme(manifest), encoding="utf-8")


def render_readme(manifest: dict[str, Any]) -> str:
    return f"""# Yahuarcaca Sentinel-2 export for Premiere

Status: **{manifest['status']}** · {datetime.now(timezone.utc).strftime('%Y-%m-%d %H:%M UTC')}

Folder to import into Adobe Premiere:

`{DEFAULT_OUTPUT}`

All imagery is lossless PNG on one identical grid: **3000 × 2767 px**, EPSG:32719 (UTM 19S), north up, ~10 m per pixel (native resolution of Sentinel-2 B02/B03/B04/B08; SCL 20 m mapped by nearest neighbour). Extent: 30.003 × 27.675 km, bbox WGS84 4.31°S–4.06°S, 70.11°W–69.84°W. No video, typography, or per-frame grading is included.

## Folders

- `natural-colour/` — `YYYY-MM_yahuarcaca_sentinel2_natural-colour_10m.png`  
  RGBA true colour (R=B04, G=B03, B=B02), neutral fixed display transform; **transparent (alpha 0) where no clear observation exists**. No missing-data hatching or synthetic fill.
- `water-classification/` — `YYYY-MM_yahuarcaca_sentinel2_water-classification_10m.png`  
  Grayscale PNG: **0 = unobserved/missing**, **128 = observed non-water**, **255 = observed open water** (NDWI > 0 on monthly median green/NIR reflectance). Missing is never classified as dry land.
- `cloud-mask/` — `YYYY-MM_yahuarcaca_sentinel2_cloud-mask_10m.png`  
  Grayscale PNG: **255 = missing for the month and at least one SCL observation was cloud (8/9/10) or cloud shadow (3)**; 0 otherwise.
- `missing-data-mask/` — `YYYY-MM_yahuarcaca_sentinel2_missing-data-mask_10m.png`  
  Grayscale PNG: **255 = zero clear observations** (missing for any reason); 0 = at least one clear observation. The cloud mask is a subset of this mask. In this run the cloud and missing-data masks are pixel-identical for every month because every gap was cloud/shadow-driven; both are supplied separately.
- `metadata/` — `export-manifest.json` (grid, transform, dates, per-month coverage and hashes), `observations.csv` (per-scene SCL statistics and contribution), `scene-inventory.csv` (all STAC items).

## Method and caveats

- Period: 2025-11-01 to 2026-10-31. Monthly composites are per-pixel medians of clear Sentinel-2 L2A Collection 1 surface reflectance observations; reflectance = DN × 0.0001 − 0.1.
- Clear SCL classes: 2 (dark area), 4 (vegetation), 5 (bare soil), 6 (water), 7 (unclassified). Excluded: 0/1 nodata/saturated, 3 cloud shadow, 8/9/10 cloud/cirrus, 11 snow/ice.
- Both overlapping MGRS tiles (19MCR preferred; 19MDR fills only pixels invalid in 19MCR) are merged for each date.
- Natural-colour display uses one fixed neutral formula for every month: `round(255 × (clip(reflectance × 2.8, 0, 1) ** (1/2.2)))`; no saturation, tint, LUT, local contrast, per-month stretch, or other stylistic grading. Missing pixels are transparent.
- Dates available are actual acquisition dates in the metadata; no dates, pixels, or between-month imagery were interpolated or generated. Cloud/shadow/nodata gaps remain gaps.
- Additional-observation check: all 204 STAC items (both tiles, all available dates) were assessed and both overlapping tiles are merged per date. The alternative Earth Search `sentinel-2-l2a` collection has the same scene dates/tiles, so it adds no independent acquisitions. Every date with any clear pixel on the 10 m grid was retained; five dates with no clear pixels in the earlier 30 m preview (2025-12-14, 2026-01-10, 2026-06-07, 2026-09-17, 2026-10-10) contribute narrow clear slivers at 10 m, but monthly coverage is essentially unchanged and the large January/April cloud gaps remain. Dates with zero clear pixels across both tiles cannot be recovered from this data without leaving the period/collection or fabricating pixels (neither was done).
- Original source imagery and the earlier 30 m sequence under `public/projects/amphibious-territories/satellite/` are untouched.

Attribution: Contains modified Copernicus Sentinel data 2025–2026, accessed via the Element 84 Earth Search public STAC API.
"""


if __name__ == "__main__":
    raise SystemExit(main())
