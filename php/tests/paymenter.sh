#!/bin/sh
set -eu
cd "$(dirname "$0")"
: "${PAYMENTER_ROOT:?Set PAYMENTER_ROOT to the absolute Paymenter source directory}"
TRI_STAGE="$(mktemp -d)"
export TRI_STAGE
trap 'rm -rf "$TRI_STAGE"' EXIT
mkdir -p "$TRI_STAGE/app/private"
sh ../paymenter/build.sh "$TRI_STAGE/Triangles"
php -n paymenter.php
