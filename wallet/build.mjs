import { cpSync } from 'node:fs';
import { build } from 'esbuild';
import { readFileSync, writeFileSync, mkdirSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';

mkdirSync('dist/extension', { recursive: true });
const { metafile } = await build({
    entryPoints: ['app.js'], outfile: 'dist/extension/app.js',
    bundle: true, minify: true, metafile: true, platform: 'browser'
});
const read = path => readFileSync(path, 'utf8');
const html = read('index.html');
const css = read('style.css');
const js = read('dist/extension/app.js');
writeFileSync('dist/extension/index.html', html);
writeFileSync('dist/extension/style.css', css + '\nbody { width: 380px }\n');
const manifest = {
    manifest_version: 3, name: 'TRI Pocket Preview', version: '0.2.0', minimum_chrome_version: '106',
    action: { default_popup: 'index.html' }
};
writeFileSync('dist/extension/manifest.json', JSON.stringify(manifest, null, 2));

const hash = value => "'sha256-" + createHash('sha256').update(value).digest('base64') + "'";
writeFileSync('dist/TRI-Pocket.html', html
    .replace("style-src 'self'", 'style-src ' + hash(css))
    .replace("script-src 'self'", 'script-src ' + hash(js))
    .replace('<link rel="stylesheet" href="style.css">', () => '<style>' + css + '</style>')
    .replace('<script src="app.js" defer></script>', '')
    .replace('</body>', () => '<script>' + js + '</script></body>'));

const packages = new Set(Object.keys(metafile.inputs)
    .filter(path => path.includes('node_modules/'))
    .map(path => path.match(/.*node_modules\/((?:@[^/]+\/)?[^/]+)/)[1]));
let notices = '';
for (const name of packages) {
    const dir = 'node_modules/' + name;
    notices += name + '\n' + read(dir + '/' + readdirSync(dir).find(file => /^license(\.md)?$/i.test(file))) + '\n';
}
writeFileSync('dist/extension/NOTICE.txt', notices);

cpSync('dist/extension', 'dist/connect', { recursive: true });
writeFileSync('dist/connect/manifest.json', JSON.stringify({
    ...manifest, name: 'TRI Pocket Connect Preview', permissions: ['activeTab', 'scripting']
}, null, 2));
