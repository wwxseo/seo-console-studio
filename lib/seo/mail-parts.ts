export function mailParts(text: string, html?: string) {
  const part = (type: string, value: string) =>
    [
      'Content-Type: text/' + type + '; charset=utf-8',
      'Content-Transfer-Encoding: base64',
      '',
      btoa(Array.from(new TextEncoder().encode(value), (c) => String.fromCharCode(c)).join(''))
        .match(/.{1,76}/g)
        ?.join('\r\n') || '',
    ].join('\r\n');
  if (!html) return part('plain', text);
  const boundary = 'studio_' + crypto.randomUUID();
  return [
    'Content-Type: multipart/alternative; boundary="' + boundary + '"',
    '',
    '--' + boundary,
    part('plain', text),
    '--' + boundary,
    part('html', html),
    '--' + boundary + '--',
    '',
  ].join('\r\n');
}
