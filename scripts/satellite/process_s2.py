#!/usr/bin/env python3
"""Reproducible Sentinel-2 L2A monthly composites for the Amphibious Territories case study.

Data source
    Element 84 Earth Search public STAC API (https://earth-search.aws.element84.com/v1),
    collection ``sentinel-2-c1-l2a`` (Sentinel-2 Collection 1 Level-2A surface reflectance).
    No authentication, no Google Earth Engine, no paid APIs.

Study area
    Yahuarcaca lagoon system / Leticia / Amazon River, Amazonas, Colombia.
    Centre: 4.1878 S, 69.9711 W. Fixed UTM 19S (EPSG:32719) grid shared by every frame.

Method
    * Search STAC for the requested months, inspect SCL classification rasters per scene
      using Cloud-Optimized GeoTIFF range reads (/vsicurl), never full product downloads.
    * Cloud, cloud-shadow, saturated, nodata and snow pixels are excluded using the SCL
      scene classification layer (valid classes 2, 4, 5, 6, 7).
    * Where two adjacent MGRS tiles overlap the study area on the same date, the tile that
      fully covers the area (19MCR) is preferred; 19MDR only fills pixels that 19MCR masks.
    * Per-month, per-pixel median of surface reflectance over valid observations. Pixels
      with zero clear observations are left as missing data and are never interpolated or
      fabricated. Months with fewer than ``--min-dates`` usable acquisition dates are
      documented as data gaps and not rendered.
    * Three synchronised outputs per month: natural-colour RGB, silver-grey monochrome, and
      an NDWI open-water extent mask (missing data hatched separately from land).
    * Fixed projection, grid, reflectance scaling and colour grading across all frames.

The archived full-period run uses a 1000-pixel-wide grid (~30 m output pixels).
For a review crop and silent editorial MP4 from existing verified PNGs, run
``export_sequence.py``. This does not change the original monthly composites.
"""
from __future__ import annotations

import argparse
import csv
import json
import warnings
from collections import defaultdict
from dataclasses import dataclass
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from typing import Any

import numpy as np
import rasterio
from PIL import Image, ImageDraw, ImageFont
from pystac_client import Client
from rasterio.enums import Resampling
from rasterio.transform import Affine
from rasterio.warp import transform_bounds
from rasterio.windows import from_bounds

# --------------------------------------------------------------------------------------
# Configuration
# --------------------------------------------------------------------------------------

REPO_ROOT = Path(__file__).resolve().parents[2]
DEFAULT_OUTPUT_DIR = REPO_ROOT / "public/projects/amphibious-territories/satellite"
DEFAULT_CACHE_DIR = Path(__file__).resolve().parent / ".cache"

API_URL = "https://earth-search.aws.element84.com/v1"
COLLECTION = "sentinel-2-c1-l2a"

STUDY_NAME = "Yahuarcaca lagoon system · Leticia · Amazon River"
STUDY_CENTER_LAT_LON = (-4.1878, -69.9711)
# Coherent extent spanning the Yahuarcaca floodplain lakes, Leticia, adjacent floodplain
# forest and the Amazon River corridor. (west, south, east, north) in EPSG:4326.
BBOX_WGS84 = (-70.11, -4.31, -69.84, -4.06)
TARGET_CRS = "EPSG:32719"  # WGS 84 / UTM zone 19S

# The observation period requested for the case study (inclusive).
PERIOD_START = date(2025, 11, 1)
PERIOD_END = date(2026, 10, 31)
PERIOD_END_EXCLUSIVE = date(2026, 11, 1)
PREVIEW_MONTHS = ("2026-04", "2026-09")

BANDS = ("red", "green", "blue", "nir")
SCALE = 0.0001
OFFSET = -0.1  # Collection 1 L2A BOA offset (verified from STAC raster:bands metadata)
SCL_VALID_CLASSES = (2, 4, 5, 6, 7)  # dark area, vegetation, bare, water, unclassified
SCL_CLOUD_CLASSES = (8, 9, 10)  # medium/high probability cloud, cirrus
SCL_SHADOW_CLASSES = (3,)
SCL_NODATA_CLASSES = (0, 1)
SCL_SNOW_CLASSES = (11,)

# Fixed display grading shared by every frame (no per-frame auto-stretch).
RGB_GAIN = 2.8
RGB_GAMMA = 2.2
MONO_GAIN = 2.9
MONO_GAMMA = 2.2
MONO_LIFT = 0.07
MONO_RANGE = 0.86
MONO_TINT = (0.965, 0.975, 0.985)  # restrained cool silver-grey
NDWI_THRESHOLD = 0.0

# Minimum fraction of clear study pixels an individual scene/date must have to be
# downloaded / counted as a usable observation date.
MIN_SCENE_CLEAR_FRACTION = 0.0005

# Season phase boundaries mirrored from the existing Amphibious Territories timeline
# (four equal phases over the Nov-Oct observation year) for metadata alignment only.
SEASON_PHASES = (
    (0.0, 0.25, "Rising waters"),
    (0.25, 0.5, "High waters"),
    (0.5, 0.75, "Falling waters"),
    (0.75, 1.0000001, "Low waters"),
)

ATTRIBUTION = (
    "Contains modified Copernicus Sentinel data 2025–2026, processed by the Sensing "
    "Stewardship Amphibious Territories satellite pipeline. Sentinel-2 Level-2A surface "
    "reflectance accessed through the Element 84 Earth Search public STAC API "
    "(https://earth-search.aws.element84.com/v1). Sentinel data are subject to the "
    "Copernicus Sentinel Data Terms and Conditions "
    "(https://sentinel.esa.int/documents/247904/690755/Sentinel_Data_Legal_Notice)."
)

GDAL_ENV_OPTIONS = {
    "GDAL_DISABLE_READDIR_ON_OPEN": "EMPTY_DIR",
    "CPL_VSIL_CURL_ALLOWED_EXTENSIONS": ".tif",
    "GDAL_HTTP_MULTIPLEX": "YES",
    "GDAL_HTTP_VERSION": "2",
    "VSI_CACHE": "FALSE",
    "GDAL_HTTP_TIMEOUT": "60",
    "GDAL_HTTP_CONNECTTIMEOUT": "15",
}

# Palette for the three rendered variants (0-255 RGB).
MISSING_RGB_BASE = (30, 35, 38)
MISSING_RGB_HATCH = (58, 66, 70)
WATER_PALETTE = {
    "water": (42, 104, 118),
    "land": (188, 184, 170),
    "missing_base": (48, 54, 58),
    "missing_hatch": (92, 100, 104),
}


# --------------------------------------------------------------------------------------
# Grid and helpers
# --------------------------------------------------------------------------------------


@dataclass(frozen=True)
class Grid:
    crs: str
    width: int
    height: int
    left: float
    bottom: float
    right: float
    top: float
    transform: Affine

    @property
    def width_m(self) -> float:
        return self.right - self.left

    @property
    def height_m(self) -> float:
        return self.top - self.bottom

    @property
    def bounds(self) -> tuple[float, float, float, float]:
        return (self.left, self.bottom, self.right, self.top)

    @property
    def resolution(self) -> tuple[float, float]:
        return (abs(self.transform.a), abs(self.transform.e))

    def as_dict(self) -> dict[str, Any]:
        return {
            "crs": self.crs,
            "width_px": self.width,
            "height_px": self.height,
            "width_km": round(self.width_m / 1000, 3),
            "height_km": round(self.height_m / 1000, 3),
            "resolution_m": [round(self.resolution[0], 2), round(self.resolution[1], 2)],
            "bounds_utm": {
                "left": round(self.left, 2),
                "bottom": round(self.bottom, 2),
                "right": round(self.right, 2),
                "top": round(self.top, 2),
            },
            "affine_transform": [
                round(self.transform.a, 6),
                0.0,
                round(self.transform.c, 2),
                0.0,
                round(self.transform.e, 6),
                round(self.transform.f, 2),
            ],
        }


def build_grid(width: int) -> Grid:
    left, bottom, right, top = transform_bounds(
        "EPSG:4326", TARGET_CRS, *BBOX_WGS84, densify_pts=21
    )
    width_m = right - left
    height_m = top - bottom
    height = max(1, round(width * height_m / width_m))
    xres = width_m / width
    yres = height_m / height
    transform = Affine(xres, 0.0, left, 0.0, -yres, top)
    return Grid(TARGET_CRS, width, height, left, bottom, right, top, transform)


def month_range(start: date, end: date) -> list[str]:
    months: list[str] = []
    year, month = start.year, start.month
    while (year, month) <= (end.year, end.month):
        months.append(f"{year:04d}-{month:02d}")
        month += 1
        if month == 13:
            year += 1
            month = 1
    return months


def month_dates(month: str) -> tuple[date, date]:
    year, mon = (int(p) for p in month.split("-"))
    first = date(year, mon, 1)
    nxt = date(year + (mon == 12), mon % 12 + 1, 1)
    return first, nxt - timedelta(days=1)


def phase_for_t(t: float) -> str:
    for lo, hi, name in SEASON_PHASES:
        if lo <= t < hi:
            return name
    return SEASON_PHASES[-1][2]


def timeline_for_month(month: str) -> dict[str, Any]:
    first, last = month_dates(month)
    mid = first + timedelta(days=14)
    total_days = (PERIOD_END_EXCLUSIVE - PERIOD_START).days
    start_t = (first - PERIOD_START).days / total_days
    end_t = ((last + timedelta(days=1)) - PERIOD_START).days / total_days
    mid_t = (mid - PERIOD_START).days / total_days
    month_index = (first.year - PERIOD_START.year) * 12 + (first.month - PERIOD_START.month)
    return {
        "month": month,
        "month_index": month_index,
        "t_start": round(start_t, 4),
        "t_end": round(end_t, 4),
        "t_midpoint": round(mid_t, 4),
        "season_phase": phase_for_t(mid_t),
        "phase_boundaries_t": [0.0, 0.25, 0.5, 0.75, 1.0],
        "note": (
            "Proposed mapping to the existing 0-1 seasonal timeline by day of the "
            "Nov 2025-Oct 2026 observation year; visual phase alignment awaits approval."
        ),
    }


def make_client() -> Client:
    return Client.open(API_URL, timeout=60)


def search_items(client: Client, start: date, end: date) -> list[Any]:
    search = client.search(
        collections=[COLLECTION],
        bbox=list(BBOX_WGS84),
        datetime=f"{start.isoformat()}T00:00:00Z/{end.isoformat()}T23:59:59Z",
        limit=500,
    )
    items = list(search.items())
    return sorted(items, key=lambda it: (it.datetime, it.id))


def dt_utc(item: Any) -> datetime:
    value = item.datetime
    if value.tzinfo is None:
        return value.replace(tzinfo=timezone.utc)
    return value.astimezone(timezone.utc)


def tile_code(item: Any) -> str:
    return str(item.properties.get("grid:code", ""))


def tile_preference(item: Any) -> tuple[int, str]:
    # MGRS 19MCR fully covers the study area; 19MDR only overlaps its eastern edge.
    code = tile_code(item)
    return (0 if "19MCR" in code else 1, item.id)


def scene_cloud_pct(item: Any) -> float | None:
    value = item.properties.get("eo:cloud_cover")
    return None if value is None else round(float(value), 2)


def write_csv(path: Path, rows: list[dict[str, Any]], columns: list[str]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", newline="", encoding="utf-8") as handle:
        writer = csv.DictWriter(handle, fieldnames=columns, extrasaction="ignore")
        writer.writeheader()
        for row in rows:
            writer.writerow(row)


# --------------------------------------------------------------------------------------
# STAC metadata / inventory
# --------------------------------------------------------------------------------------


def inventory_row(item: Any) -> dict[str, Any]:
    dt = dt_utc(item)
    return {
        "month": dt.strftime("%Y-%m"),
        "acquisition_date": dt.date().isoformat(),
        "datetime_utc": dt.isoformat().replace("+00:00", "Z"),
        "item_id": item.id,
        "collection": item.collection_id or COLLECTION,
        "tile": tile_code(item),
        "platform": item.properties.get("platform", ""),
        "processing_baseline": item.properties.get("s2:processing_baseline", ""),
        "eo_cloud_cover_pct": scene_cloud_pct(item) if scene_cloud_pct(item) is not None else "",
        "s2_cloud_shadow_pct": item.properties.get("s2:cloud_shadow_percentage", ""),
        "s2_nodata_pct": item.properties.get("s2:nodata_pixel_percentage", ""),
        "stac_item_href": item.get_self_href() or "",
    }


def inventory_summary(inventory: list[dict[str, Any]], months: list[str]) -> dict[str, Any]:
    by_month: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for row in inventory:
        by_month[row["month"]].append(row)
    summary = {}
    for month in months:
        rows = by_month.get(month, [])
        dates = sorted({row["acquisition_date"] for row in rows})
        tiles: dict[str, int] = defaultdict(int)
        for row in rows:
            tiles[row["tile"]] += 1
        summary[month] = {
            "item_count": len(rows),
            "distinct_acquisition_dates": dates,
            "tile_counts": dict(sorted(tiles.items())),
            "note": (
                "No Sentinel-2 L2A items returned for this month in the study-area search."
                if not rows
                else "STAC inventory only; study-area SCL assessment is recorded per processed month."
            ),
        }
    return summary


# --------------------------------------------------------------------------------------
# Raster window reads and caching
# --------------------------------------------------------------------------------------


def _read_window(href: str, grid: Grid, resampling: Resampling) -> np.ndarray:
    with rasterio.Env(**GDAL_ENV_OPTIONS):
        with rasterio.open(f"/vsicurl/{href}") as src:
            window = from_bounds(*grid.bounds, transform=src.transform)
            return src.read(
                1,
                window=window,
                out_shape=(grid.height, grid.width),
                resampling=resampling,
                boundless=True,
                fill_value=0,
            )


def load_item_windows(
    item: Any,
    grid: Grid,
    cache_dir: Path,
    use_cache: bool = True,
    allow_band_download: bool = True,
    log: Any = print,
) -> dict[str, Any]:
    """Read or fetch SCL and band windows for one STAC item at the fixed grid.

    SCL is always inspected first; if the scene has effectively no clear study-area
    pixels, the four spectral bands are not requested.
    """
    cache_path = cache_dir / "windows" / f"w{grid.width}" / f"{item.id}.npz"
    if use_cache and cache_path.exists():
        data = np.load(cache_path)
        arrays = {key: data[key] for key in data.files}
        if "scl" in arrays:
            if not allow_band_download and not all(b in arrays for b in BANDS):
                return {"scl": arrays["scl"], "bands": None, "from_cache": True}
            if all(b in arrays for b in BANDS) or "scl" in arrays:
                bands = {b: arrays[b] for b in BANDS} if all(b in arrays for b in BANDS) else None
                return {"scl": arrays["scl"], "bands": bands, "from_cache": True}

    scl = _read_window(item.assets["scl"].href, grid, Resampling.nearest)
    clear_fraction = float(np.isin(scl, SCL_VALID_CLASSES).mean())
    bands: dict[str, np.ndarray] | None = None
    if clear_fraction >= MIN_SCENE_CLEAR_FRACTION and allow_band_download:
        bands = {}
        for name in BANDS:
            bands[name] = _read_window(item.assets[name].href, grid, Resampling.bilinear)

    if use_cache:
        cache_path.parent.mkdir(parents=True, exist_ok=True)
        payload = {"scl": scl}
        if bands is not None:
            payload.update(bands)
        # Write atomically so an interrupted run never leaves a corrupt cache entry.
        tmp_path = cache_path.with_suffix(".tmp.npz")
        np.savez_compressed(tmp_path, **payload)
        tmp_path.replace(cache_path)

    return {"scl": scl, "bands": bands, "from_cache": False}


def scl_stats(scl: np.ndarray) -> dict[str, float]:
    total = float(scl.size)
    return {
        "scl_usable_pct": round(float(np.isin(scl, SCL_VALID_CLASSES).sum()) / total * 100, 2),
        "scl_cloud_pct": round(float(np.isin(scl, SCL_CLOUD_CLASSES).sum()) / total * 100, 2),
        "scl_cloud_shadow_pct": round(
            float(np.isin(scl, SCL_SHADOW_CLASSES).sum()) / total * 100, 2
        ),
        "scl_nodata_pct": round(float(np.isin(scl, SCL_NODATA_CLASSES).sum()) / total * 100, 2),
        "scl_snow_pct": round(float(np.isin(scl, SCL_SNOW_CLASSES).sum()) / total * 100, 2),
    }


# --------------------------------------------------------------------------------------
# Rendering
# --------------------------------------------------------------------------------------


def hatch_mask(shape: tuple[int, int], width: int) -> np.ndarray:
    """Deterministic diagonal hatch used for missing-data pixels."""
    height, w = shape
    yy, xx = np.indices((height, w), dtype=np.int32)
    period = max(10, round(width / 85))
    stroke = max(1, period // 6)
    return ((xx + yy) % period) < stroke


def render_rgb(reflectance: dict[str, np.ndarray], valid: np.ndarray, width: int) -> np.ndarray:
    rgb = np.stack([reflectance["red"], reflectance["green"], reflectance["blue"]], axis=-1)
    out = np.zeros((valid.shape[0], valid.shape[1], 3), dtype=np.uint8)
    scaled = np.clip(rgb * RGB_GAIN, 0.0, 1.0) ** (1.0 / RGB_GAMMA)
    out[valid] = np.round(scaled[valid] * 255).astype(np.uint8)
    out[~valid] = MISSING_RGB_BASE
    hatch = hatch_mask(valid.shape, width) & ~valid
    out[hatch] = MISSING_RGB_HATCH
    return out


def silver_tone(luminance: np.ndarray, valid: np.ndarray, width: int) -> tuple[np.ndarray, np.ndarray]:
    v = np.clip(luminance * MONO_GAIN, 0.0, 1.0) ** (1.0 / MONO_GAMMA)
    v = MONO_LIFT + MONO_RANGE * v
    v = np.clip(v, 0.0, 1.0)
    missing = ~valid
    hatch = hatch_mask(valid.shape, width) & missing
    v[missing] = MISSING_RGB_BASE[0] / 255.0
    v[hatch] = MISSING_RGB_HATCH[0] / 255.0
    return v, hatch


def render_mono(reflectance: dict[str, np.ndarray], valid: np.ndarray, width: int) -> np.ndarray:
    luminance = (
        0.2126 * reflectance["red"]
        + 0.7152 * reflectance["green"]
        + 0.0722 * reflectance["blue"]
    )
    v, _ = silver_tone(luminance, valid, width)
    out = np.zeros((valid.shape[0], valid.shape[1], 3), dtype=np.uint8)
    for channel, tint in enumerate(MONO_TINT):
        out[..., channel] = np.round(np.clip(v * tint, 0.0, 1.0) * 255).astype(np.uint8)
    # Keep the missing-data hatch neutral grey rather than tinted.
    hatch = hatch_mask(valid.shape, width) & ~valid
    out[hatch] = MISSING_RGB_HATCH
    return out


def render_water(reflectance: dict[str, np.ndarray], valid: np.ndarray, width: int) -> np.ndarray:
    green = np.maximum(reflectance["green"], 0.0)
    nir = np.maximum(reflectance["nir"], 0.0)
    ndwi = (green - nir) / (green + nir + 1e-6)
    water = valid & (ndwi > NDWI_THRESHOLD)
    out = np.zeros((valid.shape[0], valid.shape[1], 3), dtype=np.uint8)
    out[valid] = WATER_PALETTE["land"]
    out[water] = WATER_PALETTE["water"]
    out[~valid] = WATER_PALETTE["missing_base"]
    hatch = hatch_mask(valid.shape, width) & ~valid
    out[hatch] = WATER_PALETTE["missing_hatch"]
    return out


def save_png(array: np.ndarray, path: Path) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    Image.fromarray(array).save(path, optimize=True)


# --------------------------------------------------------------------------------------
# Month processing
# --------------------------------------------------------------------------------------


def process_month(
    month: str,
    items: list[Any],
    grid: Grid,
    cache_dir: Path,
    min_dates: int,
    use_cache: bool,
    log: Any,
) -> dict[str, Any]:
    """Build cloud-masked median composites and render preview files for one month."""
    first, last = month_dates(month)
    rows: list[dict[str, Any]] = []
    by_date: dict[str, list[Any]] = defaultdict(list)
    for item in items:
        dt = dt_utc(item)
        if first <= dt.date() <= last:
            by_date[dt.date().isoformat()].append(item)

    per_date: dict[str, dict[str, Any]] = {}
    errors: list[str] = []
    for day in sorted(by_date):
        date_items = sorted(by_date[day], key=tile_preference)
        merged_valid = np.zeros((grid.height, grid.width), dtype=bool)
        merged_bands = {
            name: np.zeros((grid.height, grid.width), dtype=np.uint16) for name in BANDS
        }
        for item in date_items:
            try:
                result = load_item_windows(item, grid, cache_dir, use_cache=use_cache, log=log)
            except Exception as exc:  # keep the run reproducible if one scene fails
                errors.append(f"{item.id}: {type(exc).__name__}: {exc}")
                log(f"  ! failed {item.id}: {exc}")
                continue
            scl = result["scl"]
            stats = scl_stats(scl)
            bands = result["bands"]
            valid = np.isin(scl, SCL_VALID_CLASSES)
            contributed = 0.0
            if bands is not None:
                take = valid & ~merged_valid
                contributed = float(take.mean() * 100)
                for name in BANDS:
                    merged_bands[name][take] = bands[name][take]
                merged_valid |= take
            obs = {
                "month": month,
                "acquisition_date": day,
                "datetime_utc": dt_utc(item).isoformat().replace("+00:00", "Z"),
                "item_id": item.id,
                "collection": item.collection_id or COLLECTION,
                "tile": tile_code(item),
                "platform": item.properties.get("platform", ""),
                "processing_baseline": item.properties.get("s2:processing_baseline", ""),
                "eo_cloud_cover_pct": (
                    scene_cloud_pct(item) if scene_cloud_pct(item) is not None else ""
                ),
                **stats,
                "contributed_pixels_pct": round(contributed, 2),
                "bands_fetched": bands is not None,
                "read_source": "cache" if result["from_cache"] else "stac-cog",
                "stac_item_href": item.get_self_href() or "",
                "scl_asset_href": item.assets["scl"].href,
                "red_asset_href": item.assets["red"].href,
                "green_asset_href": item.assets["green"].href,
                "blue_asset_href": item.assets["blue"].href,
                "nir_asset_href": item.assets["nir"].href,
            }
            rows.append(obs)
        date_clear_fraction = float(merged_valid.mean())
        if merged_valid.any():
            per_date[day] = {
                "valid": merged_valid,
                "bands": merged_bands,
                "clear_fraction": date_clear_fraction,
            }
            log(
                f"  {day}: study-area clear {date_clear_fraction * 100:.1f}% "
                f"({len(date_items)} tile item{'s' if len(date_items) != 1 else ''})"
            )
        else:
            log(f"  {day}: no clear study-area pixels — excluded")

    used_dates = sorted(per_date)
    status = "available" if len(used_dates) >= min_dates else "insufficient_observations"
    log(f"  {month}: {len(used_dates)} usable date(s), {len(rows)} item(s) assessed")

    frame: dict[str, Any] = {
        "month": month,
        "label": first.strftime("%B %Y"),
        "status": status,
        "files": {},
        "acquisition_dates_assessed": sorted(by_date),
        "dates_used_in_composite": used_dates,
        "items_assessed": len(rows),
        "date_clear_fraction": {
            day: round(data["clear_fraction"], 4) for day, data in sorted(per_date.items())
        },
        "timeline": timeline_for_month(month),
        "errors": errors,
    }

    if status == "available":
        shape = (len(used_dates), grid.height, grid.width)
        valid_count = np.zeros((grid.height, grid.width), dtype=np.uint16)
        for day in used_dates:
            valid_count += per_date[day]["valid"].astype(np.uint16)
        valid = valid_count > 0
        composite_dn = np.zeros((len(BANDS), grid.height, grid.width), dtype=np.float32)
        for band_index, name in enumerate(BANDS):
            stack = np.full(shape, np.nan, dtype=np.float32)
            for date_index, day in enumerate(used_dates):
                data = per_date[day]
                mask = data["valid"]
                stack[date_index][mask] = data["bands"][name][mask].astype(np.float32)
            with warnings.catch_warnings():
                warnings.simplefilter("ignore", category=RuntimeWarning)
                median = np.nanmedian(stack, axis=0)
                composite_dn[band_index] = np.nan_to_num(median, nan=0.0)
            del stack
        reflectance = {}
        for band_index, name in enumerate(BANDS):
            values = composite_dn[band_index] * SCALE + OFFSET
            reflectance[name] = np.where(valid, np.maximum(values, 0.0), 0.0).astype(np.float32)

        outputs = {
            "rgb": render_rgb(reflectance, valid, grid.width),
            "mono": render_mono(reflectance, valid, grid.width),
            "water": render_water(reflectance, valid, grid.width),
        }
        frame["valid_pixel_fraction"] = round(float(valid.mean()), 4)
        frame["missing_pixel_fraction"] = round(float((~valid).mean()), 4)
        frame["low_confidence_pixel_fraction"] = round(float((valid_count == 1).mean()), 4)
        frame["observed_pixels_by_date_count"] = {
            str(int(k)): int(v)
            for k, v in zip(*np.unique(valid_count, return_counts=True))
        }
        frame["processing_note"] = (
            f"Per-pixel median of {len(used_dates)} cloud/shadow-masked daily observation "
            "set(s) from Sentinel-2 L2A Collection 1. Pixels with zero clear observations "
            "are marked missing (hatched), never interpolated."
        )
        frame["shape"] = [grid.height, grid.width]
        frame["output_arrays"] = outputs
    else:
        frame["processing_note"] = (
            f"Only {len(used_dates)} usable clear date(s); fewer than the required "
            f"{min_dates}. No composite rendered and no imagery fabricated."
        )

    return {"frame": frame, "rows": rows}


# --------------------------------------------------------------------------------------
# Review images
# --------------------------------------------------------------------------------------


def load_font(size: int, bold: bool = False) -> ImageFont.ImageFont:
    candidates = (
        "/System/Library/Fonts/Supplemental/Arial Bold.ttf"
        if bold
        else "/System/Library/Fonts/Supplemental/Arial.ttf",
        "/System/Library/Fonts/Helvetica.ttc",
        "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"
        if bold
        else "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
    )
    for candidate in candidates:
        try:
            return ImageFont.truetype(candidate, size)
        except OSError:
            continue
    try:
        return ImageFont.load_default(size=size)
    except TypeError:  # older Pillow
        return ImageFont.load_default()


def draw_box_label(
    draw: ImageDraw.ImageDraw,
    xy: tuple[int, int],
    text: str,
    font: ImageFont.ImageFont,
    *,
    fill: tuple[int, int, int] = (246, 244, 238),
    bg: tuple[int, int, int, int] = (20, 25, 28, 200),
    pad: int = 5,
    anchor: str = "lt",
) -> tuple[int, int, int, int]:
    box = draw.textbbox((0, 0), text, font=font)
    width = box[2] - box[0]
    height = box[3] - box[1]
    x, y = xy
    if "r" in anchor:
        x -= width + 2 * pad
    if "b" in anchor:
        y -= height + 2 * pad
    rect = (x, y, x + width + 2 * pad, y + height + 2 * pad)
    draw.rectangle(rect, fill=bg)
    draw.text((x + pad - box[0], y + pad - box[1]), text, font=font, fill=fill)
    return rect


def lonlat_to_xy(lon: float, lat: float, grid: Grid) -> tuple[int, int]:
    west, south, east, north = BBOX_WGS84
    x = round((lon - west) / (east - west) * grid.width)
    y = round((north - lat) / (north - south) * grid.height)
    return (max(0, min(grid.width - 1, x)), max(0, min(grid.height - 1, y)))


def render_framing_preview(
    rgb_path: Path,
    out_path: Path,
    grid: Grid,
    month_label: str,
) -> None:
    """Render an annotated geographical-framing preview for visual approval."""
    base = Image.open(rgb_path).convert("RGBA")
    width, height = base.size
    overlay = Image.new("RGBA", base.size, (0, 0, 0, 0))
    draw = ImageDraw.Draw(overlay)
    font_body = load_font(15)
    font_small = load_font(13)
    font_bold = load_font(17, bold=True)

    # Corner coordinates.
    draw_box_label(
        draw,
        (14, 14),
        "4.06° S · 70.11° W  (NW corner)",
        font_small,
    )
    draw_box_label(
        draw,
        (width - 14, height - 14),
        "4.31° S · 69.84° W  (SE corner)",
        font_small,
        anchor="rb",
    )

    # Place markers from public coordinates (indicative, not survey control).
    markers = [
        ("Yahuarcaca lakes", -4.1933, -69.9550, "approx."),
        ("Leticia", -4.2082, -69.9393, ""),
    ]
    for index, (name, lat, lon, suffix) in enumerate(markers):
        x, y = lonlat_to_xy(lon, lat, grid)
        r = 6
        draw.ellipse((x - r - 2, y - r - 2, x + r + 2, y + r + 2), fill=(20, 25, 28, 220))
        draw.ellipse((x - r, y - r, x + r, y + r), fill=(244, 214, 132, 255))
        label = f"{name} {suffix}".strip()
        if index == 0:
            draw_box_label(draw, (x - 12, y - 42), label, font_bold, anchor="rt")
            draw.line((x, y - 12, x - 10, y - 24), fill=(20, 25, 28, 230), width=2)
        else:
            draw_box_label(draw, (x + 14, y + 10), label, font_bold)

    # North arrow.
    nx, ny = width - 46, 48
    draw_box_label(draw, (nx - 18, ny - 30), "N", font_bold)
    draw.polygon(
        [(nx, ny - 18), (nx - 9, ny + 12), (nx, ny + 5), (nx + 9, ny + 12)],
        fill=(246, 244, 238, 235),
    )

    # Scale bar: 10 km from the UTM grid width (metres per pixel is isotropic here).
    metres_per_pixel = grid.width_m / grid.width
    ten_km = 10_000.0 / metres_per_pixel
    sx, sy = 26, height - 42
    draw.rectangle(
        (sx - 12, sy - 28, sx + ten_km + 30, sy + 26),
        fill=(20, 25, 28, 190),
    )
    segment = ten_km / 2
    for i in range(2):
        x0 = sx + i * segment
        fill = (246, 244, 238, 255) if i % 2 == 0 else (20, 25, 28, 255)
        draw.rectangle(
            (x0, sy, x0 + segment, sy + 7),
            fill=fill,
            outline=(246, 244, 238, 255),
            width=1,
        )
    draw.text((sx, sy - 25), "0", font=font_small, fill=(246, 244, 238, 255))
    draw.text(
        (sx + ten_km - 20, sy - 25), "10 km", font=font_small, fill=(246, 244, 238, 255)
    )

    annotated = Image.alpha_composite(base, overlay).convert("RGB")

    margin_x = 72
    header = 128
    footer = 94
    canvas_w = width + margin_x * 2
    canvas_h = header + height + footer
    paper = (243, 241, 235)
    ink = (29, 34, 36)
    muted = (86, 94, 97)
    canvas = Image.new("RGB", (canvas_w, canvas_h), paper)
    cdraw = ImageDraw.Draw(canvas)
    cdraw.text((margin_x, 28), STUDY_NAME, font=load_font(28, bold=True), fill=ink)
    cdraw.text(
        (margin_x, 68),
        f"Study-area framing preview · Sentinel-2 L2A monthly composite · {month_label}",
        font=load_font(16),
        fill=ink,
    )
    cdraw.text(
        (margin_x, 94),
        (
            f"Fixed grid: {TARGET_CRS} (UTM 19S) · {grid.width} × {grid.height} px · "
            f"{grid.width_m / 1000:.1f} × {grid.height_m / 1000:.1f} km · "
            f"≈{grid.width_m / grid.width:.1f} m/px preview · centre "
            f"{STUDY_CENTER_LAT_LON[0]}° S, {abs(STUDY_CENTER_LAT_LON[1])}° W"
        ),
        font=load_font(13),
        fill=muted,
    )
    canvas.paste(annotated, (margin_x, header))
    cdraw.rectangle(
        (margin_x - 1, header - 1, margin_x + width, header + height),
        outline=(90, 96, 98),
        width=1,
    )
    cdraw.text(
        (margin_x, header + height + 18),
        (
            "Attribution: Contains modified Copernicus Sentinel data 2026, accessed via the "
            "Element 84 Earth Search public STAC API."
        ),
        font=load_font(13),
        fill=ink,
    )
    cdraw.text(
        (margin_x, header + height + 40),
        (
            "Pale/hatched patches indicate missing data (no cloud-free observation in the "
            "month). Marker positions are indicative, derived from public coordinates."
        ),
        font=load_font(13),
        fill=muted,
    )
    cdraw.text(
        (margin_x, header + height + 62),
        (
            "Excluded mask classes: cloud, cloud shadow, nodata/saturated, snow (Sentinel-2 "
            "SCL). Composite is a median of clear observations."
        ),
        font=load_font(13),
        fill=muted,
    )
    out_path.parent.mkdir(parents=True, exist_ok=True)
    canvas.save(out_path, optimize=True)


def render_contact_sheet(
    frames: list[dict[str, Any]],
    preview_dir: Path,
    out_path: Path,
) -> None:
    """Render a compact review sheet: months as rows, imagery variants as columns."""
    variants = [
        ("rgb", "Natural colour RGB"),
        ("mono", "Monochrome · silver-grey"),
        ("water", "Open-water extent · NDWI > 0"),
    ]
    thumb_w = 440
    aspect = frames[0]["shape"][0] / frames[0]["shape"][1]
    thumb_h = round(thumb_w * aspect)
    margin = 56
    gap = 22
    header = 130
    col_header = 36
    row_caption = 46
    grid_w = thumb_w * 3 + gap * 2
    canvas_w = margin * 2 + grid_w
    canvas_h = header + col_header + len(frames) * (thumb_h + row_caption + gap) + 108
    paper = (243, 241, 235)
    ink = (29, 34, 36)
    muted = (86, 94, 97)
    canvas = Image.new("RGB", (canvas_w, canvas_h), paper)
    draw = ImageDraw.Draw(canvas)
    draw.text(
        (margin, 28),
        "Yahuarcaca · satellite observation previews",
        font=load_font(28, bold=True),
        fill=ink,
    )
    draw.text(
        (margin, 68),
        (
            "Sentinel-2 L2A monthly cloud-masked median composites · fixed extent and "
            "grading · April 2026 (high waters) vs September 2026 (low waters)"
        ),
        font=load_font(15),
        fill=ink,
    )
    draw.text(
        (margin, 94),
        (
            "Preview only · 1000 × 922 px (≈30 m) · missing data hatched · "
            "actual observation dates and counts are listed in metadata/manifest.json"
        ),
        font=load_font(13),
        fill=muted,
    )
    for col, (_, title) in enumerate([("rgb", "RGB")] * 0 + variants):
        x = margin + col * (thumb_w + gap)
        draw.text((x, header + 4), title, font=load_font(17, bold=True), fill=ink)

    y = header + col_header
    for frame in frames:
        for col, (variant, _) in enumerate(variants):
            x = margin + col * (thumb_w + gap)
            path = preview_dir / f"{frame['month']}-{variant}.png"
            if path.exists():
                image = Image.open(path).convert("RGB").resize(
                    (thumb_w, thumb_h), Image.Resampling.LANCZOS
                )
                canvas.paste(image, (x, y))
            else:
                draw.rectangle((x, y, x + thumb_w, y + thumb_h), fill=(60, 66, 68))
                draw.text(
                    (x + 16, y + 16),
                    "No composite available\n(insufficient clear observations)",
                    font=load_font(15),
                    fill=(243, 241, 235),
                )
            draw.rectangle(
                (x - 1, y - 1, x + thumb_w, y + thumb_h),
                outline=(90, 96, 98),
                width=1,
            )
        dates = frame.get("dates_used_in_composite", [])
        valid_pct = frame.get("valid_pixel_fraction")
        missing_pct = frame.get("missing_pixel_fraction")
        observed = (
            f"{valid_pct * 100:.0f}% of pixels observed · {missing_pct * 100:.0f}% missing"
            if valid_pct is not None and missing_pct is not None
            else frame["status"]
        )
        draw.text(
            (margin, y + thumb_h + 12),
            (
                f"{frame['label']} · {len(dates)} contributing date(s): "
                f"{', '.join(d[5:] for d in dates)} · {observed}"
            ),
            font=load_font(15, bold=True),
            fill=ink,
        )
        y += thumb_h + row_caption + gap

    # Legend / attribution footer.
    footer_y = canvas_h - 104
    legend_items = [
        (WATER_PALETTE["water"], "Open water (NDWI > 0)"),
        (WATER_PALETTE["land"], "Land / non-water"),
        (WATER_PALETTE["missing_base"], "No cloud-free observation (missing)"),
    ]
    lx = margin
    for rgb, label in legend_items:
        draw.rectangle((lx, footer_y, lx + 22, footer_y + 16), fill=rgb)
        if "missing" in label:
            for offset in range(0, 22, 6):
                draw.line(
                    (lx + offset, footer_y + 15, lx + offset + 10, footer_y),
                    fill=WATER_PALETTE["missing_hatch"],
                    width=2,
                )
        draw.rectangle((lx, footer_y, lx + 22, footer_y + 16), outline=(90, 96, 98))
        draw.text((lx + 30, footer_y), label, font=load_font(13), fill=ink)
        lx += 30 + draw.textlength(label, font=load_font(13)) + 34
    draw.text(
        (margin, footer_y + 30),
        (
            "Attribution: Contains modified Copernicus Sentinel data 2025–2026, processed by "
            "the Sensing Stewardship pipeline; accessed via Element 84 Earth Search STAC API."
        ),
        font=load_font(13),
        fill=ink,
    )
    draw.text(
        (margin, footer_y + 52),
        (
            "NDWI shows optically detected open water only. Cloud masking removes part of the "
            "month; hatched gaps are absence of clear observations, not land or water."
        ),
        font=load_font(13),
        fill=muted,
    )
    draw.text(
        (margin, footer_y + 74),
        (
            "This is not a measure of complete forest inundation or water depth. Observation "
            "dates are shown in metadata; absent dates are not interpolated."
        ),
        font=load_font(13),
        fill=muted,
    )
    out_path.parent.mkdir(parents=True, exist_ok=True)
    canvas.save(out_path, optimize=True)


# --------------------------------------------------------------------------------------
# Main
# --------------------------------------------------------------------------------------


def write_attribution(out_dir: Path) -> None:
    path = out_dir / "metadata" / "attribution.txt"
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(
        "\n".join(
            [
                "Satellite imagery attribution — Amphibious Territories, Sensing Stewardship",
                "",
                ATTRIBUTION,
                "",
                "Dataset: Sentinel-2 Level-2A (Collection 1) surface reflectance",
                "STAC API: https://earth-search.aws.element84.com/v1 (public, no authentication)",
                "Collection: sentinel-2-c1-l2a",
                "Study area: Yahuarcaca lagoon system / Leticia / Amazon River, Colombia",
                "Study centre: -4.1878, -69.9711 (WGS 84)",
                "Observation period: 2025-11-01 to 2026-10-31",
                "Processing: see scripts/satellite/process_s2.py and README.md",
                "",
                "Modification note: cloud/shadow-masked monthly median composites, fixed UTM 19S "
                "(EPSG:32719) grid, natural-colour and monochrome grading, NDWI open-water "
                "classification. Missing observations are marked as missing, not filled.",
                "",
            ]
        ),
        encoding="utf-8",
    )


def write_metadata(
    out_dir: Path,
    grid: Grid,
    args: argparse.Namespace,
    frames: list[dict[str, Any]],
    observation_rows: list[dict[str, Any]],
    inventory: list[dict[str, Any]],
    months: list[str],
) -> None:
    metadata_dir = out_dir / "metadata"
    metadata_dir.mkdir(parents=True, exist_ok=True)

    # Observations CSV (item-level study-area SCL statistics and provenance).
    observation_columns = [
        "month",
        "acquisition_date",
        "datetime_utc",
        "item_id",
        "collection",
        "tile",
        "platform",
        "processing_baseline",
        "eo_cloud_cover_pct",
        "scl_usable_pct",
        "scl_cloud_pct",
        "scl_cloud_shadow_pct",
        "scl_nodata_pct",
        "scl_snow_pct",
        "contributed_pixels_pct",
        "bands_fetched",
        "read_source",
        "stac_item_href",
        "scl_asset_href",
        "red_asset_href",
        "green_asset_href",
        "blue_asset_href",
        "nir_asset_href",
    ]
    write_csv(metadata_dir / "observations.csv", observation_rows, observation_columns)

    # Full-period scene inventory from STAC search (all 12 months, both tiles).
    inventory_columns = [
        "month",
        "acquisition_date",
        "datetime_utc",
        "item_id",
        "collection",
        "tile",
        "platform",
        "processing_baseline",
        "eo_cloud_cover_pct",
        "s2_cloud_shadow_pct",
        "s2_nodata_pct",
        "stac_item_href",
    ]
    write_csv(metadata_dir / "scene-inventory.csv", inventory, inventory_columns)

    inventory_summary_by_month = inventory_summary(inventory, months)
    processed_by_month = {frame["month"]: frame for frame in frames}
    for month, summary in inventory_summary_by_month.items():
        frame = processed_by_month.get(month)
        summary["processed_in_this_run"] = frame is not None
        if frame is not None:
            summary["study_area_scl"] = {
                "dates_used": frame.get("dates_used_in_composite", []),
                "date_clear_fraction": frame.get("date_clear_fraction", {}),
                "valid_pixel_fraction": frame.get("valid_pixel_fraction"),
                "missing_pixel_fraction": frame.get("missing_pixel_fraction"),
                "status": frame["status"],
            }

    public_frames = []
    for frame in frames:
        public_frame = {k: v for k, v in frame.items() if k != "output_arrays"}
        public_frames.append(public_frame)

    data_gaps = []
    for frame in frames:
        if frame["status"] != "available":
            data_gaps.append(
                {
                    "month": frame["month"],
                    "type": "month_insufficient_observations",
                    "dates_used": frame.get("dates_used_in_composite", []),
                    "note": frame["processing_note"],
                }
            )
        elif frame.get("missing_pixel_fraction", 0) > 0:
            data_gaps.append(
                {
                    "month": frame["month"],
                    "type": "pixel_missing_no_clear_observation",
                    "missing_pixel_fraction": frame["missing_pixel_fraction"],
                    "low_confidence_pixel_fraction": frame.get("low_confidence_pixel_fraction"),
                    "note": (
                        "Hatched pixels had zero valid (SCL-clear) observations in the month. "
                        "These are data gaps, not land or water, and were not interpolated."
                    ),
                }
            )

    manifest = {
        "schema": "sensing-stewardship.satellite.manifest.v1",
        "generated_at_utc": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
        "scope": {
            "mode": args.period,
            "months_processed": [frame["month"] for frame in frames],
            "preview": args.period == "preview",
            "note": (
                "First-pass previews only (April and September 2026) for visual review; "
                "no full 12-month sequence or interface integration has been run yet."
                if args.period == "preview"
                else "Full-period processing run."
            ),
        },
        "pipeline": {
            "script": "scripts/satellite/process_s2.py",
            "requirements": "scripts/satellite/requirements.txt",
            "installation": "scripts/satellite/README.md",
            "grid_width_px": grid.width,
            "min_dates_for_composite": args.min_dates,
            "cache": "Local processing cache; not published with the imagery.",
        },
        "study_area": {
            "name": STUDY_NAME,
            "center_lat_lon": list(STUDY_CENTER_LAT_LON),
            "bbox_wgs84": {
                "west": BBOX_WGS84[0],
                "south": BBOX_WGS84[1],
                "east": BBOX_WGS84[2],
                "north": BBOX_WGS84[3],
            },
            "grid": grid.as_dict(),
        },
        "data_source": {
            "api": API_URL,
            "collection": COLLECTION,
            "access": "public STAC API; Cloud-Optimized GeoTIFF window reads via /vsicurl; no authentication",
            "product": "Sentinel-2 Collection 1 Level-2A surface reflectance",
            "observation_period": {
                "start": PERIOD_START.isoformat(),
                "end": PERIOD_END.isoformat(),
            },
            "bands": {name: f"sentinel-2-l2a:{name}" for name in BANDS},
            "scl_asset": "scl (Scene Classification Layer, 20 m native)",
            "scale": SCALE,
            "offset": OFFSET,
        },
        "masking": {
            "mask_source": "Sentinel-2 SCL scene classification layer",
            "valid_classes": list(SCL_VALID_CLASSES),
            "valid_class_names": [
                "dark area / topographic shadow (2)",
                "vegetation (4)",
                "bare soil (5)",
                "water (6)",
                "unclassified (7)",
            ],
            "excluded_classes": {
                "nodata_saturated": list(SCL_NODATA_CLASSES),
                "cloud_shadow": list(SCL_SHADOW_CLASSES),
                "cloud_medium_high_cirrus": list(SCL_CLOUD_CLASSES),
                "snow_ice": list(SCL_SNOW_CLASSES),
            },
            "tile_overlap_rule": (
                "Same-date MGRS tiles are merged only where a pixel is invalid in the "
                "preferred tile; MGRS 19MCR is preferred because it fully covers the grid, "
                "with 19MDR used only for masked pixels in the eastern overlap."
            ),
        },
        "processing": {
            "monthly_composite": (
                "Per-pixel median of valid surface reflectance observations across usable "
                "acquisition dates in each month, on an identical fixed UTM grid."
            ),
            "missing_data_policy": (
                "Pixels with zero valid observations are marked missing (hatched in previews). "
                "No synthetic imagery, temporal interpolation or gap filling is applied. "
                "Months with fewer than min_dates usable dates are not rendered."
            ),
            "reflectance_formula": "reflectance = DN * 0.0001 - 0.1",
            "min_scene_clear_fraction_for_band_fetch": MIN_SCENE_CLEAR_FRACTION,
            "grading": {
                "rgb": {"gain": RGB_GAIN, "gamma": RGB_GAMMA, "fixed_across_frames": True},
                "mono": {
                    "luminance_weights": [0.2126, 0.7152, 0.0722],
                    "gain": MONO_GAIN,
                    "gamma": MONO_GAMMA,
                    "shadow_lift": MONO_LIFT,
                    "range": MONO_RANGE,
                    "tint": list(MONO_TINT),
                    "fixed_across_frames": True,
                },
            },
            "open_water": {
                "index": "NDWI = (green - NIR) / (green + NIR)",
                "threshold": NDWI_THRESHOLD,
                "biomass_bands": ["green (B03)", "nir (B08)"],
                "palette": {k: list(v) for k, v in WATER_PALETTE.items()},
                "interpretation": (
                    "Optically detected open water only; cloud and cloud-shadow masking "
                    "covers part of the surface. Not a measure of complete forest "
                    "inundation or water depth."
                ),
            },
        },
        "timeline": {
            "period_start": PERIOD_START.isoformat(),
            "period_end": PERIOD_END.isoformat(),
            "total_days": (PERIOD_END_EXCLUSIVE - PERIOD_START).days,
            "mapping_note": (
                "Each frame records t_start, t_end, t_midpoint and a proposed season_phase "
                "aligned to the existing 0-1 seasonal timeline for later integration review. "
                "Satellite frames are monthly composites dated by their actual observations, "
                "not frames synthesised from the simulation."
            ),
            "frames": [frame["timeline"] for frame in public_frames],
        },
        "frames": public_frames,
        "inventory_by_month": inventory_summary_by_month,
        "data_gaps": data_gaps,
        "attribution": ATTRIBUTION,
        "license_note": (
            "Sentinel data are free and open under the Copernicus Sentinel Data Terms and "
            "Conditions; attribution is required. The Earth Search STAC API itself is a "
            "public Element 84 service and requires no authentication for this use."
        ),
    }
    (metadata_dir / "manifest.json").write_text(
        json.dumps(manifest, indent=2, ensure_ascii=False) + "\n", encoding="utf-8"
    )


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Sentinel-2 L2A cloud-masked monthly composites for Amphibious Territories."
    )
    parser.add_argument(
        "--period",
        choices=["preview", "full"],
        default="preview",
        help="preview: April + September 2026 only (default); full: Nov 2025 - Oct 2026.",
    )
    parser.add_argument(
        "--months",
        default="",
        help="Optional comma-separated YYYY-MM months overriding --period's month list.",
    )
    parser.add_argument(
        "--width",
        type=int,
        default=1000,
        help="Output raster width in pixels (1000 = ~30 m preview; 2000 = ~15 m; 3000 = 10 m).",
    )
    parser.add_argument(
        "--min-dates",
        type=int,
        default=3,
        help="Minimum usable clear acquisition dates required to render a monthly composite.",
    )
    parser.add_argument(
        "--cache-dir", type=Path, default=DEFAULT_CACHE_DIR, help="Window cache directory."
    )
    parser.add_argument(
        "--output-dir", type=Path, default=DEFAULT_OUTPUT_DIR, help="Project asset output root."
    )
    parser.add_argument(
        "--no-cache", action="store_true", help="Re-fetch COG windows instead of using cache."
    )
    args = parser.parse_args(argv)

    use_cache = not args.no_cache
    all_months = month_range(PERIOD_START, PERIOD_END)
    if args.months.strip():
        months = [m.strip() for m in args.months.split(",") if m.strip()]
        invalid = [m for m in months if m not in all_months]
        if invalid:
            parser.error(f"months outside observation period {PERIOD_START}..{PERIOD_END}: {invalid}")
    elif args.period == "preview":
        months = list(PREVIEW_MONTHS)
    else:
        months = all_months

    grid = build_grid(args.width)
    out_dir = args.output_dir.resolve()
    preview_dir = out_dir / "previews"
    sequence_dirs = {v: out_dir / "sequences" / v for v in ("rgb", "mono", "water")}
    print(f"Study grid: {grid.width} x {grid.height} px ({grid.crs})")
    print(f"Extent: {grid.width_m / 1000:.2f} x {grid.height_m / 1000:.2f} km, resolution {grid.resolution[0]:.1f} m")
    print(f"Period: {args.period}; months: {', '.join(months)}")

    client = make_client()
    print("Searching Earth Search STAC API ...")
    all_items = search_items(client, PERIOD_START, PERIOD_END)
    inventory = [inventory_row(item) for item in all_items]
    print(f"Inventory: {len(all_items)} Sentinel-2 L2A items across {len(all_months)} months")

    frames: list[dict[str, Any]] = []
    observation_rows: list[dict[str, Any]] = []
    arrays_by_month: dict[str, dict[str, np.ndarray]] = {}
    for month in months:
        print(f"\nProcessing {month} ...")
        month_items = [
            it for it in all_items if dt_utc(it).strftime("%Y-%m") == month
        ]
        if not month_items:
            print("  No items returned — documenting data gap.")
        result = process_month(
            month,
            month_items,
            grid,
            args.cache_dir,
            min_dates=args.min_dates,
            use_cache=use_cache,
            log=print,
        )
        frame = result["frame"]
        observation_rows.extend(result["rows"])
        if "output_arrays" in frame:
            arrays_by_month[month] = frame.pop("output_arrays")
            # Save frames to previews for preview runs, sequence folders for full runs.
            for variant, array in arrays_by_month[month].items():
                if args.period == "preview":
                    path = preview_dir / f"{month}-{variant}.png"
                else:
                    path = sequence_dirs[variant] / f"{month}.png"
                save_png(array, path)
                try:
                    frame["files"][variant] = str(path.relative_to(out_dir))
                except ValueError:
                    frame["files"][variant] = str(path)
                print(f"  saved {path.relative_to(out_dir)}")
        frames.append(frame)

    # Review aids for preview runs (or whenever previews were rendered).
    if args.period == "preview" and frames:
        for frame in frames:
            rgb_rel = frame.get("files", {}).get("rgb")
            if rgb_rel:
                rgb_path = out_dir / rgb_rel
                # Framing preview uses the September frame when available, else first frame.
                if frame["month"] == "2026-09" or frame is frames[-1]:
                    render_framing_preview(
                        rgb_path,
                        preview_dir / "framing-preview.png",
                        grid,
                        frame["label"],
                    )
        render_contact_sheet(frames, preview_dir, preview_dir / "contact-sheet.png")
        print("Saved review aids: previews/framing-preview.png, previews/contact-sheet.png")

    write_attribution(out_dir)
    write_metadata(out_dir, grid, args, frames, observation_rows, inventory, all_months)
    print(f"\nMetadata written to {(out_dir / 'metadata')}")

    # Concise terminal summary.
    for frame in frames:
        if frame["status"] == "available":
            print(
                f"  {frame['month']}: {len(frame['dates_used_in_composite'])} dates, "
                f"observed {frame['valid_pixel_fraction'] * 100:.1f}%, "
                f"missing {frame['missing_pixel_fraction'] * 100:.1f}%"
            )
        else:
            print(f"  {frame['month']}: {frame['status']} — no frame rendered")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
