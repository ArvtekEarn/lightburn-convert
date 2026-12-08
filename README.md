# LightBurn .lbrn / .lbrn2 → SVG, DXF, PDF, PNG, JPG

Free in-browser converter for LightBurn project files (.lbrn2 and the older .lbrn): SVG (layers as colours, engraving
images included) for xTool Creative Space, Glowforge, Cricut, Inkscape; DXF R12 (one DXF layer per LightBurn layer);
vector PDF at real size; PNG/JPG at 300 dpi; batch ZIP. Nothing is uploaded. Pages in EN, FR, DE, IT, NL, ES, PT, plus
5 guide pages per language (DXF, PDF, PNG/JPG, xTool/Glowforge/Cricut, open/view).

- `python3 build.py` → `dist/` (base https://arvtekearn.github.io/lightburn-convert/, sitemap, robots). `python3 tests/seo_check.py [--live]`.
- Tests: `sh tests/fetch_corpus.sh /tmp/lbrn-corpus` once (139 public files from licensed GitHub repos), then
  `CORPUS=/tmp/lbrn-corpus sh tests/run_all.sh` (node 20; python3 with ezdxf, pymupdf, pillow, numpy, playwright).
- Code: `lib/xml.js` strict XML reader, `lib/lbrn.js` LightBurn reader (format notes at the top), `lib/svg.js`, `lib/dxf.js`,
  `lib/pdf.js` writers, `web/app.js` page. See NOTICE.md.

Not affiliated with LightBurn Software. MIT licence.
