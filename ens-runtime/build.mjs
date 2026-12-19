// Development staging only: use the current trusted Node installation.
import { build } from 'esbuild';
import { builtinModules } from 'node:module';
import { createHash } from 'node:crypto';
import { copyFile, chmod, mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';

const here = dirname(fileURLToPath(import.meta.url));
if (process.argv.length !== 3) throw new Error('Usage: node ens-runtime/build.mjs NEW_OUTPUT_DIRECTORY');
const out = resolve(process.argv[2]);
// Refuse to overwrite an existing installation or previous staging area.
await mkdir(out);
const runtime = join(out, 'ens-runtime');
try {
    await mkdir(runtime);
    const script = join(runtime, 'ens-desktop.mjs');
    const node = join(runtime, process.platform === 'win32' ? 'node.exe' : 'node');
    const result = await build({
        entryPoints: [join(here, '..', 'ens-desktop.mjs')],
        outfile: script, bundle: true, platform: 'node', format: 'esm',
        target: 'node20', legalComments: 'eof', metafile: true,
        nodePaths: [join(here, 'node_modules')],
        define: { 'process.env.WS_NO_BUFFER_UTIL': '"1"', 'process.env.WS_NO_UTF_8_VALIDATE': '"1"' },
        minifySyntax: true,
        banner: { js: "import { createRequire as __createRequire } from 'node:module'; const require = __createRequire(import.meta.url);" },
    });
    const builtins = new Set(builtinModules.flatMap(n => [n, 'node:' + n]));
    for (const output of Object.values(result.metafile.outputs)) {
        for (const dependency of output.imports) {
            if (dependency.external && !builtins.has(dependency.path)) {
                throw new Error('Unexpected external bundle dependency: ' + dependency.path);
            }
        }
    }
    await copyFile(process.execPath, node);
    if (process.platform !== 'win32') await chmod(node, 0o755);
    // Exercise the actual staged executable with no RPC configuration or wallet.
    const env = process.platform === 'win32' && process.env.SystemRoot
        ? { SystemRoot: process.env.SystemRoot } : {};
    for (const [input, error] of [
        ['{}', 'invalid_request'],
        [JSON.stringify({ action: 'lookup', name: 'example.eth' }), 'lookup_failed'],
    ]) {
        const result = spawnSync(node, [script], { input, encoding: 'utf8', env, timeout: 10000 });
        if (result.error || result.status !== 1 || result.stderr ||
            JSON.stringify(JSON.parse(result.stdout)) !== JSON.stringify({ ok: false, error })) {
            throw new Error('Staged bridge smoke test failed.');
        }
    }
    // Construct the bundled public client without performing any RPC calls.
    const smoke = spawnSync(node, ['--input-type=module', '-e',
        'const { createOptions } = await import(process.argv[1]);' +
        'const { client, normalize } = await createOptions();' +
        'if (client.chain.id !== 1 || client.ccipRead !== false || client.cacheTime !== 0 || normalize("Example.eth") !== "example.eth") process.exit(1);',
        pathToFileURL(script).href], {
        encoding: 'utf8', timeout: 10000,
        env: { ...env, TRI_ENS_RPC_URL: 'https://example.invalid/' },
    });
    if (smoke.error || smoke.status !== 0 || smoke.stderr || smoke.stdout) {
        throw new Error('Bundled dependency smoke test failed.');
    }
    const sha256 = async p => createHash('sha256').update(await readFile(p)).digest('hex');
    await writeFile(join(out, 'build-pins.json'), JSON.stringify({
        platform: process.platform, arch: process.arch, nodeVersion: process.version,
        TRI_ENS_NODE_SHA256: await sha256(node),
        TRI_ENS_BRIDGE_SHA256: await sha256(script),
    }, null, 2) + '\n');
    console.log('Development ENS runtime staged; no network requests or wallet operations.');
} catch (error) {
    // Only remove the previously nonexistent directory created by this script.
    await rm(out, { recursive: true, force: true });
    throw error;
}
