# MAYA assets for the 3D HQ

Original RN 101 works by MAYA (RN101-ART-NNN), rendered by the trusted renderer of RN-INFRA-013 into embedded-only
GLB files. A file may be added here only together with its `MANIFEST.json` entry (task id, private delivery branch
`maya/<eventId>`, sha256, bytes, triangles); `test/office3d.test.mjs` refuses anything else. Limits: 512 KB per
file, 4 MB in total, 20 000 triangles per file, no external `uri`. Load them with the vendored `GLTFLoader`, on
demand (per floor), and fall back to the built-in primitive geometry when a file is missing or fails to load.
