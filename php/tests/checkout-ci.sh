#!/usr/bin/env bash
# Only the CI service database and a new temporary document root are supported.
set -euo pipefail
[[ ${GITHUB_ACTIONS:-} == true && ${TRI_DB_PORT:-} =~ ^[0-9]{1,5}$ ]] || exit 2
root=$(mktemp -d)
server=
cleanup() {
    if [[ -n "$server" ]]; then
        kill "$server" 2>/dev/null || true
        wait "$server" 2>/dev/null || true
    fi
    rm -rf -- "$root"
}
trap cleanup EXIT
export TRI_TEST_WP="$root/site"
export TRI_TEST_CHROMIUM
TRI_TEST_CHROMIUM=$(command -v google-chrome)
site() { wp --path="$TRI_TEST_WP" "$@"; }
mkdir "$TRI_TEST_WP"
site core download --version=7.2 --locale=en_US
curl -fsSL --retry 3 https://downloads.wordpress.org/plugin/woocommerce.11.3.2.zip -o "$root/wc.zip"
site config create --dbname=tri_disposable --dbuser=tri_test --dbpass=local_test_only \
    --dbhost="127.0.0.1:$TRI_DB_PORT" --skip-salts --extra-php <<'PHP'
define('WP_ENVIRONMENT_TYPE', 'local');
define('WP_HTTP_BLOCK_EXTERNAL', true);
define('TRI_DISPOSABLE_STORE', true);
define('DISABLE_WP_CRON', true);
define('AUTOMATIC_UPDATER_DISABLED', true);
PHP
mkdir -p "$TRI_TEST_WP/wp-content/mu-plugins"
echo "<?php add_filter('pre_wp_mail', '__return_true');" > "$TRI_TEST_WP/wp-content/mu-plugins/no-mail.php"
site core install --url=http://127.0.0.1:8119 --title=Fixture --admin_user=fixture \
    --admin_email=fixture@example.invalid --admin_password="$(openssl rand -hex 24)" --skip-email
site rewrite structure '/%postname%/'
unzip -q "$root/wc.zip" -d "$TRI_TEST_WP/wp-content/plugins"
cp -R php/triangles-pay "$TRI_TEST_WP/wp-content/plugins/"
site plugin activate woocommerce
activate_gateway() {
    # Use WordPress activation directly so the CLI does not run admin redirects.
    site option update woocommerce_coming_soon no
    site eval '
        require_once ABSPATH . "wp-admin/includes/plugin.php";
        WC_Install::create_pages();
        $plugin = "triangles-pay/triangles-pay.php";
        $result = activate_plugin($plugin);
        if (is_wp_error($result)) { WP_CLI::error($result->get_error_message()); }
        if (!is_plugin_active($plugin)) { WP_CLI::error("Inactive TRI plugin"); }
        WP_CLI::success("Activated TRI gateway");
    '
    site eval 'if (!class_exists("WooCommerce") || !function_exists("Triangles\\Merchant\\invoice")) { WP_CLI::error("Gateway missing"); }'
}
activate_gateway
site plugin list --fields=name,version,status --skip-update-check
php -S 127.0.0.1:8119 -t "$TRI_TEST_WP" >"$root/server.log" 2>&1 &
server=$!
curl --retry 5 --retry-connrefused -fsS http://127.0.0.1:8119/ -o /dev/null
kill -0 "$server"
node php/tests/checkout.mjs

# Stop the browser fixture before switching this disposable site's table prefix.
kill "$server"
wait "$server" || true
server=
for storage in legacy hpos; do
    site config set table_prefix "tri_${storage}_" --type=variable
    site core install --url=http://127.0.0.1:8119 --title=Crash --admin_user=fixture \
        --admin_email=fixture@example.invalid --admin_password="$(openssl rand -hex 24)" --skip-email
    site option update home http://127.0.0.1:8119
    site option update siteurl http://127.0.0.1:8119
    site plugin activate woocommerce
    site option update woocommerce_custom_orders_table_data_sync_enabled no
    site option update woocommerce_custom_orders_table_enabled "$([[ $storage == hpos ]] && echo yes || echo no)"
    site option update woocommerce_hpos_datastore_caching_enabled yes
    activate_gateway
    node php/tests/checkout-crash.mjs "$storage"
done
