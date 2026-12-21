#!/bin/zsh
# Download a generated pose and turn it into public/oyo/<name>.webp (trimmed, 720px).
# usage: scripts/oyo/get.sh <name> <image-url>
DIR=${0:A:h}
ROOT=${DIR:h:h}
TMP=$(mktemp -d)
curl -s -o "$TMP/$1.png" "$2" && python3 "$DIR/prep.py" "$TMP/$1.png" "$ROOT/public/oyo/$1.webp" 720
