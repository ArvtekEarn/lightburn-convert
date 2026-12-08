# lightburn-convert (small bet, converter pattern pass 5; built 8 Dec 2026, private, NOT live)

## What
Static page: LightBurn `.lbrn2` / `.lbrn` → SVG, DXF, PDF, PNG, JPG, batch ZIP. In the browser, nothing uploaded, free.
EN/FR/DE/IT/NL/ES/PT + 5 guide pages per language (42 pages). Sibling of studio3-convert and fcm-convert (same audience:
crafters with cutters and lasers; cross-links in the footer).

## Why (evidence, checked 8 Dec 2026)
- Google autocomplete (suggestqueries, 8 Dec) has the query in every target language:
  EN "lbrn2 to svg / dxf / png / jpg / pdf", "lbrn2 to svg free / online", "lbrn to svg converter", "lbrn file viewer",
  "lbrn file converter", "convert lightburn file to svg (free / without lightburn)", "convert lightburn file to xtool",
  "lbrn2 to xcs"; FR "convertisseur lbrn2 en svg", "convertir lbrn2 a pdf", "ouvrir fichier lbrn2", "fichier lbrn2 gratuit";
  DE "lbrn in svg umwandeln", "lightburn datei in svg / dxf / xtool umwandeln", "lightburn datei in xtool öffnen";
  ES "convertir lbrn2 a svg / pdf / dxf", "abrir archivo lbrn2"; PT "converter arquivo lbrn2 para pdf", "abrir arquivo lbrn2 online";
  IT "lbrn2 file converter / viewer" (English phrasing); NL nothing (small market, page kept for the cluster).
- Why people need it: free/paid laser designs are shared as .lbrn2 (Etsy, maker sites, GitHub: 1,956 public .lbrn2 files
  on GitHub code search), but xTool Creative Space, Glowforge, Cricut and LaserGRBL cannot open them, and LightBurn is
  a paid licence (price not re-checked here).
- Paid proof: weak/indirect. No TrustMRR earner for LightBurn conversion (scan of 'convert|laser|lbrn' slugs 8 Dec).
  Paid only: the LightBurn licence itself (Fiverr gigs not checked). Demand evidence is
  search, not money. Same as studio3/fcm.

## Competitors (8 Dec 2026)
- lbrn2-to-svg.jlucaso.com (jlucaso1/lbrn2-to-svg, MIT, 7★): bare demo page, EN, .lbrn2 → SVG only, no SEO text.
- strataburn.com/converter (Sand-Point-Studios-LLC/lbrn2xcs, MIT): .lbrn/.lbrn2 → xTool .xcs (+SVG), in browser, 13 MB
  download, EN only, "opening soon" site. Strongest competitor for the xTool intent; we do not write .xcs.
- OpenBurn (MIT desktop app, 42★, EN/ES): opens .lbrn2, but an install.
- Upload converters (Convertio, Zamzar…): no LBRN support found. No free page in FR/DE/IT/NL/PT found.
Gap we fill: 7 languages, SEO guide pages per intent, DXF/PDF/PNG/JPG and batch, layer colours, images, legacy .lbrn.

## v1 (done)
- `lib/lbrn.js`: Rect (rounded), Ellipse, Polygon, Path (encoded .lbrn2 lists, legacy `<V>/<P>`, LineClosed/Open,
  shared VertID/PrimID), Group, Text (letter outlines from BackupPath; text without outlines → SVG `<text>` + note),
  Bitmap (PNG/JPEG, copies via SourceHash), layers (names, hidden flag, tool layers T1/T2), MirrorX/Y origin, thumbnail.
  Damaged single shapes are skipped with a note; broken XML → clean "could not read" message.
- Output: SVG one `<g>` per layer in LightBurn colours (option: all black), DXF R12 one layer per LightBurn layer (ACI
  colour), vector PDF, PNG/JPG 300 dpi with dpi written, ZIP. Hidden layers left out unless ticked.

## Tests (8 Dec, all green)
- 7 unit tests (`node --test tests/`): vertex encoding, XML reader, every shape kind at exact coordinates on a
  hand-written fixture, legacy + mirrored fixture, writers, bad inputs → LbrnError; corruption: 1,554 truncated/byte-
  changed files (2 fixtures + 40 public) → 513 converted, 1,041 clean errors, 0 other exceptions.
- Corpus: 139 public files (127 .lbrn2, 12 .lbrn, LightBurn 0.9.07 → 2.1.04, licensed repos: MIT, GPL, CC-BY-SA,
  Unlicense…; `tests/corpus.txt`): all parse; every DXF passes ezdxf audit with polyline count = SVG subpaths; every PDF
  opens in PyMuPDF at the SVG size. **Our drawing vs the thumbnail LightBurn saved in the file: 85 comparable files,
  median match 1.00, 82/85 ≥ 0.8**; the 3 below are stale thumbnails, checked by eye (`tests/thumb_known.txt`).
  This check found and fixed: MirrorX/Y origin handling (24 → 6 mismatches), hidden layers, text placement.
- Chromium e2e (FR page): bad file message, notes, SVG/DXF/PDF/PNG/JPG/ZIP checked with ezdxf/PyMuPDF/Pillow, options,
  12 real files without error, 7 languages, a guide page, mobile screenshot (docs/).
- Build: 42 pages, `seo_check` ok (titles, canonicals, reciprocal hreflang, sitemap).

## Not verified / gaps
- Outputs not imported into real xTool Creative Space, Glowforge, Cricut or LightBurn (none here). SVG is plain
  mm-based SVG 1.1 like studio3-convert's (which also is unverified in Design Space).
- Layer colours approximate LightBurn's palette (no official list). Text saved without outlines (156 of 412 text
  objects in the corpus, mostly old files) is not vectorised: needs the font. No .xcs output (StrataBurn has it).
- Not handled: LightBurn 2.x "Offset"/"Virtual array" objects if they exist as their own Shape types (none in corpus;
  unknown types are skipped with a note), image adjustments (gamma, contrast), dithering, laser settings.

## Money and kill rule
Free page, €0 expected at first; the test is traffic. Later, if visits come: a coffee link or an .xcs export.
Kill rule: < 300 visits in 8 weeks after indexing → stop (page stays up, no more work).

## Launch steps (need his Go)
1. Make ArvtekEarn/lightburn-convert public, push `dist/` to gh-pages (as studio3/fcm/clip).
2. Add `lightburn-convert/sitemap.xml` to the org root robots.txt and index page; add a footer link from studio3/fcm.
3. Him: submit the sitemap in Search Console (1 min, his account) — card.
4. Live check: `python3 tests/seo_check.py --live`, `E2E_URL=https://arvtekearn.github.io/lightburn-convert/ python3 tests/e2e.py`.
