# Yahuarcaca satellite sequence

The processing script `process_s2.py` queries the public Sentinel-2 L2A
collection via Element 84 Earth Search. The existing 2025-11–2026-10 run used
`--period full --width 1000` on a fixed EPSG:32719 grid. Its monthly natural
colour, monochrome and NDWI-classified open-water PNGs remain in
`public/projects/amphibious-territories/satellite/sequences/{rgb,mono,water}`.
`metadata/manifest.json` records each acquisition, processing settings, dates
used in each monthly median, and missing coverage. No dates or pixels are
interpolated.

After installing `requirements.txt` into a virtual environment, rerunning:

```sh
python scripts/satellite/process_s2.py --period full --width 1000
python scripts/satellite/export_sequence.py
```

The second command **only reads** the verified PNGs and manifest. It creates
pixel-exact fixed-crop PNGs in `sequences/lakes/{rgb,mono,water}` with
`metadata/export.json` (including compositing periods, actual acquisition
dates, projection, crop bounds, resolution and valid-pixel fractions). It also
makes a silent, date-labelled MP4 at
`previews/yahuarcaca-lakes-2025-2026.mp4` for editorial review in Premiere.
The preview holds each monthly frame for two seconds; its 2× display is
nearest-neighbour, not higher-resolution imagery or additional observations.
Keep the original PNGs for editing and analytical comparison.

**Interpretation:** March and September offer clearer high/low-water examples
than April and September: the April crop has only ~52% clear pixels versus
~99% in March and 100% in September. The original ~30 km frame makes the lakes
small. Cloud/shadow masking leaves substantial gaps in some months; monthly
medians blend distinct dates and suppress short-lived changes; ~30 m rendered
pixels obscure narrow channels. NDWI > 0 on median green/NIR reflectance
detects visible open water, not flooded forest beneath canopy, actual lagoon
extent or water depth. Sediment, atmospheric haze, edge pixels and aquatic
vegetation can also change the classification. Compare dates and valid-pixel
coverage alongside imagery rather than reading a wet/dry boundary into the
classified mask. The focused crop is fixed across all frames.
