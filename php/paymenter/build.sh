#!/bin/sh
set -eu
cd "$(dirname "$0")"
dest=${1:?Supply an absolute path to a new Triangles directory}
case "$dest" in /*/Triangles) ;; *) exit 1 ;; esac
mkdir "$dest"
cp Triangles/Triangles.php Triangles/instructions.php ../triangles-pay/Payments.php "$dest/"
