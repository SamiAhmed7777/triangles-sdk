#!/bin/sh
set -eu
cd "$(dirname "$0")"
: "${FOSSBILLING_ROOT:?Set absolute FOSSBilling source path}" "${TRI_TWIG_AUTOLOAD:?Set Twig autoloader path}"
stage="$(mktemp -d)"
trap 'rm -rf "$stage"' EXIT
sh ../fossbilling/build.sh "$stage/adapter.zip"
cp "$FOSSBILLING_ROOT/src/library/Payment/Adapter/Custom.php" "$stage/"
unzip -q "$stage/adapter.zip" -d "$stage/Triangles"
php fossbilling-adapter.php "$stage/Triangles"
if [ -n "${FOSSBILLING_OLD_ROOT:-}" ]; then
    cp "$FOSSBILLING_OLD_ROOT/src/library/Payment/Adapter/Custom.php" "$stage/"
    php -r '
        require $argv[1];
        try {
            new Payment_Adapter_Triangles([]);
        } catch (RuntimeException $e) {
            if ($e->getMessage() === "TRI requires FOSSBilling manual approval support.") {
                echo "Incompatible offline adapter refused\n";
                exit(0);
            }
            throw $e;
        }
        exit(1);
    ' "$stage/Triangles/Triangles.php"
fi
