const { test } = require('node:test');
const assert = require('node:assert/strict');
const ts = require('typescript');
const fs = require('node:fs');
require.extensions['.ts'] = (m, f) => m._compile(ts.transpileModule(fs.readFileSync(f, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
}).outputText, f);
const { tileTrend, trendArea } = require('../components/console/gsc-trend.ts');
test('GSC tile separates real zeros, holes and unfinalized points', () => {
  const p = tileTrend([{clicks:2},{clicks:0},{clicks:33,missing:true},{clicks:9},{clicks:12,partial:true}], 'clicks');
  assert.deepEqual(p.values,[2,0,null,9,12]);
  assert.equal(p.fill.match(/M/g).length,2);
  assert.ok(p.y(0) > p.y(2));
  assert.match(p.partial, /^M188,19L250,5/);
  assert.ok(!p.solid.includes('250,5'));
});
test('GSC tile keeps isolated samples and never invents a trend', () => {
  for (const rows of [[],[{}],[{clicks:Infinity}],[{clicks:NaN}],[{clicks:null}]]) {
    const p = tileTrend(rows, 'clicks');
    assert.equal(p.fill + p.solid + p.partial, '');
    assert.deepEqual(p.dots, []);
  }
  const single = tileTrend([{position:3}], 'position');
  assert.deepEqual(single.dots,[{x:126,y:32,partial:false}]);
  const flat = tileTrend([{clicks:0},{clicks:0}], 'clicks');
  assert.equal(flat.y(0),61);
  assert.doesNotMatch(flat.solid + flat.fill, /NaN|Infinity/);
});
test('a better ranking rises, and the main chart closes each run independently', () => {
  const p = tileTrend([{position:4},{position:9}], 'position');
  assert.ok(p.y(4) < p.y(9));
  const area = trendArea([null,5,4,null,0,6,null], i => i*10, v => 50-v, 50);
  assert.deepEqual(area.split('Z'), ['M10,45L20,46L20,50L10,50','M40,50L50,44L50,50L40,50','']);
});

const { inkGrid, inkTone } = require('../components/console/gsc-texture.ts');
test('Dither motion changes the ink, with stable grid density and bounded opacity', () => {
  const grid = inkGrid(252, 64, 1, .7);
  const retina = inkGrid(504, 128, 2, .7);
  assert.equal(grid.length, 126 * 32);
  assert.equal(retina.length, grid.length);
  const tones = grid.map(c => inkTone(c, 0));
  assert.deepEqual(retina.map(c => inkTone(c, 0)), tones);
  assert.ok(tones.some(t => t > .6) && tones.some(t => t < -.6));
  assert.ok(tones.every(t => Number.isFinite(t) && Math.abs(t) <= 1));
  assert.ok(grid.filter((c, i) => Math.abs(inkTone(c, 2) - tones[i]) > .1).length > 500);
});
test('Independent metric phases change the pattern without moving the lattice', () => {
  const a = inkGrid(253, 65, 1, 3.9), b = inkGrid(253, 65, 1, 5.8);
  assert.deepEqual(a.map(c => [c.x,c.y]), b.map(c => [c.x,c.y]));
  assert.notDeepEqual(a.map(c => inkTone(c, 4)), b.map(c => inkTone(c, 4)));
  assert.deepEqual(inkGrid(0, 64, 2, .7), []);
});
