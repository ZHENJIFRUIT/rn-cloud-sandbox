# RN-INFRA-012 — visual asset delivery: evaluation (NOT enabled)

Current state: MAYA outputs are text only (`checkOutputs`: .md/.txt/.csv/.json, ≤ 8 files, ≤ 1 MB each, ≤ 3 MB).
This PR does not widen that. Tests assert PNG/JPG/WebP/SVG/GLB are still refused.

## Capability, stated honestly
- The MAYA routine is a Claude model with text tools. It **cannot generate raster images** (PNG/JPG/WebP) and
  **cannot generate GLB models** natively. It can write SVG markup and procedural geometry code as text, but those
  are code, not reviewed artwork.
- No paid image/3D generation service may be added (no new fees). So today the real art deliverable is an original
  **text specification**; the 3D HQ renders figures procedurally from such specs (see `office/3d` on
  `rn-pilot/office-3d-001`).

## If binary delivery is approved later — proposed limits (each format its own review)
| Format | Max size | Validation before commit | Refuse |
|---|---|---|---|
| SVG | 200 KB | XML parse; element allowlist (svg, g, path, rect, circle, ellipse, line, polyline, polygon, linearGradient, radialGradient, stop, defs, title); attribute allowlist | `script`, `foreignObject`, `style` with `url(`/`@import`, any `href`/`xlink:href` not starting `#`, event attributes `on*`, external entities/DOCTYPE |
| PNG | 2 MB | magic `89 50 4E 47`; IHDR ≤ 2048×2048; re-encode to strip text/exif chunks | APNG, non-image chunks after IEND |
| JPG | 2 MB | magic `FF D8 FF`; ≤ 2048×2048; strip EXIF/GPS/XMP | CMYK/progressive oddities failing decode |
| WebP | 2 MB | RIFF…WEBP header; ≤ 2048×2048; strip metadata | animated WebP |
| GLB | 5 MB | magic `glTF`, version 2, JSON chunk parse; buffers/images embedded only | any external `uri`, `KHR_*` extensions outside an allowlist, > 50k triangles, > 4 textures |

Always: files only under `drafts/<eventId>/` on a NEW private branch; sha256 per file in the DONE receipt; a
provenance JSON next to each asset (`origin: original`, tool used, prompt/spec hash, licence `all rights RN`);
nothing public until NOVA/Owner review; no third-party or AI-service asset without a recorded licence.

Decision needed from NOVA/Owner before any of this is built: which format first (recommendation: SVG, because the
model can author it as text and the allowlist is small), and who reviews the rendered result.
