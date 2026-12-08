#!/bin/sh
# Full check: unit tests; every fixture and CORPUS file (sh tests/fetch_corpus.sh) converted to SVG/DXF/PDF and checked
# (ezdxf audit, polyline count, PDF size, match with the thumbnail LightBurn saved); build + SEO check; browser test.
# Needs node 20, python3 with ezdxf, pymupdf, pillow, numpy, playwright. Usage: CORPUS=/tmp/lbrn-corpus sh tests/run_all.sh
set -e
cd "$(dirname "$0")/.."
node --test tests/ 2>&1 | grep -E '^# (pass|fail)|corruption:'
node --test tests/ >/dev/null
out=$(mktemp -d)
node tests/dump.mjs "$out" tests/fixtures ${CORPUS:+$CORPUS}
python3 tests/check_outputs.py "$out" | grep -E "^(FAIL|thumbnail|outputs)"
python3 build.py >/dev/null
python3 tests/seo_check.py
python3 tests/e2e.py 2>&1 | grep -v Deprecation | grep -v 'px = im'
