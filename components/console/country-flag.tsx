import regions from '../../lib/seo/regions.json';

const codes = new Map<string, string>();
for (const [iso3, iso2] of Object.entries(regions)) {
  codes.set(iso3, iso2);
  codes.set(iso2.toLowerCase(), iso2);
}

export function CountryFlag({ value }: { value?: string }) {
  const code = codes.get(value?.trim().toLowerCase() || '');
  return (
    <span
      aria-hidden="true"
      style={{
        display: 'inline-block',
        width: 22,
        marginRight: 6,
        fontSize: 16,
        lineHeight: '20px',
        verticalAlign: 'middle',
        textAlign: 'center',
      }}
    >
      {code ? String.fromCodePoint(...Array.from(code, (c) => 0x1f1e6 + c.charCodeAt(0) - 65)) : '🌐'}
    </span>
  );
}
