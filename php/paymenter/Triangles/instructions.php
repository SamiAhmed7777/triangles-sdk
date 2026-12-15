<div>
<?php if (isset($triQuote['amount'], $triQuote['address'])): ?>
    <p>Pay <?= htmlspecialchars($triQuote['amount'], ENT_QUOTES, 'UTF-8') ?> TRI to this address</p>
    <p><code style="overflow-wrap:anywhere"><?= htmlspecialchars($triQuote['address'], ENT_QUOTES, 'UTF-8') ?></code></p>
    <p>Send only once. This invoice stays pending until the merchant verifies payment manually.</p>
<?php else: ?>
    <p>TRI payment instructions are unavailable. Contact the merchant before sending any payment.</p>
<?php endif ?>
</div>
