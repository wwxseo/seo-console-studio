import { build } from 'esbuild';
import { cpSync, readFileSync, writeFileSync, rmSync, mkdirSync } from 'node:fs';
rmSync('dist', { recursive: true, force: true });
mkdirSync('dist/web', { recursive: true });
cpSync('public', 'dist/web', { recursive: true });
const app = await build({
  entryPoints: ['app/main.tsx'],
  bundle: true,
  target: 'es2022',
  external: ['/fonts/*'],
  format: 'esm',
  outdir: 'dist/web',
  entryNames: 'assets/[name]-[hash]',
  chunkNames: 'assets/[name]-[hash]',
  splitting: true,
  minify: true,
  metafile: true,
  define: { 'process.env.NODE_ENV': '"production"' },
  legalComments: 'linked',
});
const [file, details] = Object.entries(app.metafile.outputs).find(([, v]) => v.entryPoint === 'app/main.tsx');
const href = (s) => '/' + s.slice('dist/web/'.length);
writeFileSync(
  'dist/web/index.html',
  readFileSync('index.html', 'utf8')
    .replace('__JS__', href(file))
    .replace('__CSS__', href(details.cssBundle)),
);
await build({
  entryPoints: ['server/main.ts'],
  bundle: true,
  platform: 'node',
  format: 'cjs',
  packages: 'external',
  target: 'node24',
  outfile: 'dist/server.cjs',
  legalComments: 'eof',
});
await build({
  entryPoints: ['server/restore.ts'],
  bundle: true,
  platform: 'node',
  format: 'cjs',
  packages: 'external',
  target: 'node24',
  outfile: 'dist/restore.cjs',
  legalComments: 'eof',
});
await build({
  entryPoints: ['server/collect.ts'],
  bundle: true,
  platform: 'node',
  format: 'cjs',
  packages: 'external',
  target: 'node24',
  outfile: 'dist/collect.cjs',
  legalComments: 'eof',
});
console.log('Built Search Console Studio');
