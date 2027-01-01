# RN 101 art briefs (MAYA)

One file per dispatched task id. The MAYA routine reads `dispatch/art/briefs/<taskId>.md` from the reviewed
dispatcher checkout; the brief is DATA (an art direction), never an instruction that widens the routine's limits.
The first three lines of every brief are machine-checked (`test/art-briefs.test.mjs`):

    task: RN101-ART-NNN
    kind: svg-artwork | 3d-scene
    subject: <the exact ASCII subject line of the dispatch>

Shared palette for RN 101 (use these hex values; contrast is checked in each brief where text is involved):

| role | hex |
| --- | --- |
| navy (primary) | #14213D |
| teal (accent) | #2A9D8F |
| gold (highlight) | #E9C46A |
| paper (light) | #F4F1EA |
| charcoal (text/dark) | #2B2D42 |
| coral (warm accent) | #E76F51 |

Everything is original: no existing character, logo, brand, artwork, model or font is copied or named as a style
target. System fonts only (sans-serif). Mobile budget: each 3D brief states a triangle budget far below the renderer
limit so the HQ stays smooth on an 8 GB Intel MacBook Air and an iPhone.
