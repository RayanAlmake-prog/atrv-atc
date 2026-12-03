// Bundles the TypeScript client tests with esbuild, then runs every *.test file with node:test.
import { build } from 'esbuild';
import { readdirSync, mkdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
const out = 'var/test-build';
mkdirSync(out, { recursive: true });
const ts = readdirSync('tests/src').filter(f => f.endsWith('.test.ts')).map(f => `tests/src/${f}`);
await build({ entryPoints: ts, bundle: true, platform: 'node', format: 'esm', outdir: out, outExtension: { '.js': '.mjs' }, logLevel: 'warning', define: { __ATRV_TARGET__: '"web"' } });
const files = [...readdirSync(out).filter(f => f.endsWith('.test.mjs')).map(f => `${out}/${f}`), ...readdirSync('tests').filter(f => f.endsWith('.test.mjs')).map(f => `tests/${f}`)];
const r = spawnSync(process.execPath, ['--disable-warning=ExperimentalWarning', '--test', ...files], { stdio: 'inherit' });
process.exit(r.status ?? 1);
