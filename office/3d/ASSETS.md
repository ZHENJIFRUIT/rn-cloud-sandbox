# RN 101 3D HQ — asset and licence list (RN101-3D-001)

| Item | Source | Licence | Where | Check |
|---|---|---|---|---|
| three.js r171 (`three.module.min.js`, `three.core.min.js`) | npm `three@0.171.0` (tarball sha256 `56e45bcf…e454aa`) | MIT (`vendor/three/LICENSE`) | `office/3d/vendor/three/` | file sha256 pinned in `test/office3d.test.mjs` |
| OrbitControls (three.js addon, r171) | same package, `examples/jsm/controls/OrbitControls.js` | MIT (same) | `office/3d/vendor/three/addons/controls/` | sha256 pinned |
| Office, furniture, elevator, six figures | written in code from primitive shapes (`lib/scene.mjs`) by CLAUDE | original, this repository | — | no model / texture / image / font / audio files allowed under `office/3d/` (test) |
| Text on signs | drawn at runtime with the device's system font (canvas) | no font file shipped | — | — |

Not used: downloaded 3D models, textures, HDRIs, fonts, music, third-party characters, CDN scripts.
Any future asset (e.g. DOT's open-source model research, MAYA's character spec) needs its licence and source added
here before it enters the repo.
