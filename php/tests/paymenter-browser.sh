#!/bin/bash
set -euo pipefail
test "${GITHUB_ACTIONS:-}" = true
test "$PWD" = "$GITHUB_WORKSPACE/paymenter-source"
export APP_ENV=testing APP_URL=http://127.0.0.1:8127 MAIL_MAILER=array QUEUE_CONNECTION=database
export SESSION_DRIVER=file CACHE_STORE=array DB_CONNECTION=sqlite DB_DATABASE="$PWD/database/tri-browser.sqlite"
test ! -e "$DB_DATABASE"
touch "$DB_DATABASE"
php artisan migrate --seed --no-interaction
export TRI_FIXTURE_PASSWORD="$(openssl rand -hex 24)"
TRI_INVOICE_PATH="$(php ../php/tests/paymenter-browser.php prepare)"
export TRI_INVOICE_PATH
php artisan serve --host=127.0.0.1 --port=8127 --tries=1 > "$RUNNER_TEMP/tri-server.log" 2>&1 &
server=$!
trap 'kill "$server" 2>/dev/null || true' EXIT
curl --fail --silent --show-error --retry 8 --retry-connrefused --retry-delay 1 "$APP_URL/login" -o /dev/null
node ../php/tests/paymenter-browser.mjs
php ../php/tests/paymenter-browser.php check
