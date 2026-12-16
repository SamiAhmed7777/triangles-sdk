import QRCode from 'qrcode';
import { uri } from '../payments.js';
import { inspect } from './verify.js';

const el = id => document.getElementById(id);
const result = document.querySelector('section');
let revision = 0;
let timer;
function reset() {
    clearInterval(timer);
    revision++;
    result.replaceChildren();
    result.hidden = true;
}
function switchView(trade) {
    reset();
    el('request').hidden = trade;
    el('trade').hidden = !trade;
    el('receive').setAttribute('aria-pressed', String(!trade));
    el('exchange').setAttribute('aria-pressed', String(trade));
    el('warning').textContent = trade
        ? 'Signatures cannot prove identity, funds, asset authenticity or settlement. No messages are sent.'
        : 'Never enter recovery words or keys. No funds move here.';
}
el('receive').onclick = () => switchView(false);
el('exchange').onclick = () => switchView(true);
document.addEventListener('input', reset);
document.addEventListener('submit', async event => {
    event.preventDefault();
    reset();
    const current = revision;
    let nodes;
    try {
        if (event.target === el('request')) {
            const url = await uri(el('address').value, el('amount').value);
            nodes = [await QRCode.toCanvas(url, { width: 224 }), url];
        } else {
            const t = await inspect(el('offer').value, el('reply').value);
            if (revision !== current) return;
            nodes = [
                t.taker ? 'Both signatures match' : 'Maker signature matches',
                'Offer ' + t.id, 'Maker gives ' + t.gives, 'Maker wants ' + t.wants,
                'Maker · ' + t.maker, ...(t.taker ? ['Responder · ' + t.taker] : []),
                'Expires ' + new Date(t.expires * 1000).toISOString()
            ].join('\n');
            nodes = [nodes];
            timer = setInterval(() => {
                if (Date.now() >= t.expires * 1000) {
                    reset();
                    result.textContent = 'Offer expired.';
                    result.hidden = false;
                }
            }, 500);
        }
    } catch (error) {
        nodes = [error.message];
    }
    if (current !== revision) return;
    result.replaceChildren(...nodes);
    result.hidden = false;
    result.scrollIntoView({ block: 'nearest' });
});
