# MAYA visual delivery — evaluation and what RN-INFRA-013 enables

Instruction: issue #2 comment 8277043787 (RN-INFRA-013). Earlier evaluation: 8275426272 (RN-INFRA-012).
Nothing here is active until the canonical grant names `svg-artwork` or `3d-scene` (separate controlled activation).

| Format | Status | How it is made | Limits / checks |
| --- | --- | --- | --- |
| SVG | **enabled by code** (kind `svg-artwork`) | MAYA writes it by hand | `dispatch/art/svg-safe.mjs`: element + attribute + value allowlist; refuses script, style, foreignObject, image, use, a, animation, on*, href/xlink, namespaces, DOCTYPE/ENTITY/CDATA/comments/PI, entity refs, non-local url(), javascript:/data:/http(s):, control and bidi characters; ≤ 200 KB, ≤ 4000 elements, depth ≤ 24, canvas ≤ 4096; 1–4 files per task. Refused, never cleaned. |
| Scene JSON | **enabled by code** (kind `3d-scene`) | MAYA writes `scene.json` (rn-art-scene/1) | `dispatch/art/scene-spec.mjs`: exact key allowlist, no URL/path/texture/image/font/script field, 7 primitive shapes, ≤ 300 objects, ≤ 60 000 triangles, coordinates ±50 m, ≤ 8 clips × 48 tracks × 48 keys, ≤ 30 s, ≤ 200 KB. |
| GLB | **enabled by code**, produced only by the trusted renderer | `dispatch/art/render.mjs`: three.js r171 geometry + GLTFExporter (vendored, MIT, sha256 pinned) | embedded buffer only; no URI, image, texture, extension, camera, light or skin (`inspectGlb`); ≤ 5 MB; loads in three.js GLTFLoader (checked locally: 21 meshes, 2122 triangles, 1 clip for the sample). |
| PNG | **enabled by code**, produced only by the trusted renderer | deterministic software rasterizer in `render.mjs` (no GPU, no browser) | 640×480 preview, 2×2 supersampling, Lambert + ambient, ≤ 2 MB. |
| JPG / WebP | not enabled | — | no encoder in the pipeline; not needed for previews. |
| SVG → PNG | local evaluation only | headless Chrome on the owner's Mac rendered the sample SVG correctly | not part of the cloud pipeline (no browser guaranteed there). |
| Blender headless | not available | not installed on the owner's Mac; not installed in the cloud routine environment | adding it means a large download and native binary; DOT to research free options before any decision. |

Binding: `check-outputs --kind K` and `work-check --dir D` (which uses the kind recorded in the claim) re-render
`scene.json` and require `scene.glb`, `preview.png` and `render-manifest.json` to be byte-identical, so a hand-made
or altered binary cannot pass. Output still goes only to a new private branch `maya/<eventId>`.

Measured locally (Node 24, Intel MacBook Air): sample scene render 0.33 s; second render byte-identical.
The manifest records the scene sha256, each output sha256, triangle count and `externalResources: 0`.
