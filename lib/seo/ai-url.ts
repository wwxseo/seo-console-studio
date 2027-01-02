// One host per report. Preserve locale and path case; discard parameters and fragments.
export function pagePath(site: string, input: string) {
  const root = new URL(site.startsWith('sc-domain:') ? 'https://' + site.slice(10) : site);
  if (
    typeof input !== 'string' ||
    !/^(?:\/(?!\/)|https?:\/\/)/i.test(input) ||
    /[\u0000-\u001f\\]/.test(input)
  )
    throw new Error('请填写本站地址或以 / 开头的路径。');
  const u = new URL(input, root);
  if (
    !/^https?:$/.test(root.protocol) ||
    u.origin !== root.origin ||
    u.pathname.startsWith('//') ||
    u.username ||
    u.password ||
    !u.pathname.startsWith(root.pathname)
  )
    throw new Error('页面超出本站范围。');
  return u.pathname.replace(/\/+$/, '') || '/';
}
export function pageUrl(site: string, path: string) {
  const root = new URL(site.startsWith('sc-domain:') ? 'https://' + site.slice(10) : site);
  return root.origin + path;
}
