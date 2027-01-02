# RN 101 3D HQ — asset and licence list (RN101-3D-001)

| Item | Source | Licence | Where | Check |
|---|---|---|---|---|
| three.js r171 (`three.module.min.js`, `three.core.min.js`) | npm `three@0.171.0` (tarball sha256 `56e45bcf…e454aa`) | MIT (`vendor/three/LICENSE`) | `office/3d/vendor/three/` | file sha256 pinned in `test/office3d.test.mjs` |
| OrbitControls (three.js addon, r171) | same package, `examples/jsm/controls/OrbitControls.js` | MIT (same) | `office/3d/vendor/three/addons/controls/` | sha256 pinned |
| GLTFLoader + BufferGeometryUtils (three.js addons, r171, unmodified) | same package, `examples/jsm/loaders/GLTFLoader.js`, `examples/jsm/utils/BufferGeometryUtils.js` | MIT (same) | `office/3d/vendor/three/addons/loaders/`, `.../utils/` | sha256 pinned |
| MAYA GLB works (RN101-ART-NNN) | MAYA cloud seat, trusted RN-INFRA-013 renderer, private branch `maya/<eventId>` | original, this repository | `office/3d/assets/` | listed in `assets/MANIFEST.json` with sha256; embedded-only glTF 2.0; size caps (test) |
| Building exterior, three floors, furniture, elevator, six figures | written in code from primitive shapes (`lib/build.mjs`, `lib/scene.mjs`) by CLAUDE | original, this repository | — | no model / texture / image / font / audio files allowed under `office/3d/` (test) |
| 1F receptionist and visitor figures (RN-OFFICE-011) | written in code from primitive shapes (`lib/avatar.mjs`) by CLAUDE | original, this repository | — | no files added |
| Text on signs | drawn at runtime with the device's system font (canvas) | no font file shipped | — | — |

Not used: downloaded 3D models, textures, HDRIs, fonts, music, third-party characters, CDN scripts.
Any future asset (e.g. DOT's open-source model research, MAYA's character spec) needs its licence and source added
here before it enters the repo.
