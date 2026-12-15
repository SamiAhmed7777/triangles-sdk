#!/bin/sh
set -eu
out=${1:?Supply a new absolute ZIP path}
case "$out" in /*.zip) ;; *) exit 1 ;; esac
test ! -e "$out"
cd "$(dirname "$0")"
stage="$(mktemp -d)"
trap 'rm -rf "$stage"' EXIT
mkdir -p "$stage/lib/fossbilling" "$stage/lib/triangles-pay"
cp adapter/manifest.json adapter/Triangles.php ../../LICENSE "$stage/"
cp Instructions.php "$stage/lib/fossbilling/"
cp ../triangles-pay/Payments.php "$stage/lib/triangles-pay/"
(cd "$stage" && zip -q -X package.zip manifest.json Triangles.php LICENSE lib/*/*.php)
cp -n "$stage/package.zip" "$out"
