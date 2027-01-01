import { build } from 'esbuild';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
const outdir = resolve(process.argv[2] || 'dist/shop/assets');
const license = await readFile(new URL('../examples/rrweb-LICENSE.txt', import.meta.url), 'utf8');
const options = {
  outdir,
  bundle: true,
  minify: true,
  format: 'iife',
  target: 'es2020',
  legalComments: 'inline',
};
await build({ ...options, entryPoints: ['examples/studio-behavior-v2.js'] });
await build({
  ...options,
  entryPoints: ['examples/studio-rrweb-v2.js'],
  banner: { js: '/*!\n' + license + '\n*/' },
  plugins: [
    {
      name: 'storefront-snapshot',
      setup(api) {
        // The pinned recorder reads layout even on blocked nodes and forces offscreen
        // content to render. Omit these initial measurements only in the storefront
        // bundle. Document scroll and subsequent nested scroll events remain intact.
        api.onLoad({ filter: /@rrweb[\\/]record[\\/]dist[\\/]record\.js$/ }, async ({ path }) => {
          const original = await readFile(path, 'utf8');
          const scroll =
            /if \(!newlyAddedElement\) \{\s*if \(n\.scrollLeft\) attributes\.rr_scrollLeft = n\.scrollLeft;\s*if \(n\.scrollTop\) attributes\.rr_scrollTop = n\.scrollTop;\s*\}/g;
          const blocked = /if \(needBlock\) \{\s*const \{ width, height \} = n\.getBoundingClientRect\(\);/g;
          if (original.match(scroll)?.length !== 1 || original.match(blocked)?.length !== 1)
            throw Error('Review snapshot layout reads before upgrading rrweb');
          const contents = original
            .replace(scroll, '')
            .replace(blocked, 'if (needBlock) { const width=0,height=0;');
          return { contents, loader: 'js' };
        });
      },
    },
  ],
});
