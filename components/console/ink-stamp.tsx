'use client';
import React from 'react';

// Three interleaved layers of square ink grains. The stamp repeats without a canvas or render loop.
function stamp() {
  const paths = ['', '', ''];
  for (let y = 0; y < 16; y++) {
    for (let x = 0; x < 16; x++) {
      const noise = Math.sin(x * 33.1 + y * 72.7) * 1553;
      const tone = (noise - Math.floor(noise)) + 0.14 * Math.sin(Math.PI * (x + y) / 4)
        + 0.12 * Math.cos(y * Math.PI / 4) + 0.16 * ((x + y) % 2);
      const layer = tone < 0.31 ? 0 : tone > 0.86 ? 1 : tone > 0.68 ? 2 : -1;
      if (layer !== -1) paths[layer] += 'M' + x * 2 + ' ' + y * 2 + 'h1.45v1.45h-1.45z';
    }
  }
  return paths;
}
const grains = stamp();
export const InkStamp = React.memo(function InkStamp({ id, ink, solid }: { id: string; ink: string; solid?: boolean }) {
  return (
    <pattern id={id} width="32" height="32" patternUnits="userSpaceOnUse">
      {solid && <rect width="32" height="32" fill={ink} />}
      <path d={grains[0]} fill="var(--bg)" opacity={solid ? '.53' : '.9'} />
      <path d={grains[1]} fill={ink} />
      <path d={grains[2]} fill={ink} opacity=".55" />
    </pattern>
  );
});
