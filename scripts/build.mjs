import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pkg = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8'));
const meta = fs.readFileSync(path.join(rootDir, 'src', 'meta.txt'), 'utf8')
    .replace('{{VERSION}}', pkg.version)
    .trimEnd();

const watch = process.argv.includes('--watch');

const options = {
    entryPoints: [path.join(rootDir, 'src', 'index.js')],
    outfile: path.join(rootDir, 'x-native-translator.user.js'),
    bundle: true,
    format: 'iife',
    target: ['chrome105', 'firefox105', 'safari15.4'],
    minify: false,
    charset: 'utf8',
    loader: { '.css': 'text' },
    banner: { js: `${meta}\n` },
    define: { __XT_VERSION__: JSON.stringify(pkg.version) },
};

if (watch) {
    const ctx = await esbuild.context(options);
    await ctx.watch();
    console.log(`[build] watching src/ -> x-native-translator.user.js (v${pkg.version})`);
} else {
    await esbuild.build(options);
    console.log(`[build] x-native-translator.user.js (v${pkg.version}) built.`);
}
