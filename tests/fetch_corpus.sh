#!/bin/sh
# Download the public test files listed in tests/corpus.txt into $1 (default /tmp/lbrn-corpus). Untrusted data: never run
# anything from that folder.
set -e
d=${1:-/tmp/lbrn-corpus}; mkdir -p "$d"
here=$(dirname "$0")
grep -v '^#' "$here/corpus.txt" | cut -f2 | while read -r u; do
  n=$(printf '%s' "$u" | md5sum | cut -c1-8)_$(basename "$u" | sed 's/%20/_/g;s/[^A-Za-z0-9._-]/_/g')
  [ -s "$d/$n" ] || curl -sfL -m 60 -o "$d/$n" "$u" || echo "skip $u"
done
ls "$d" | wc -l
