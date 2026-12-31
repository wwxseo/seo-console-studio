import { mailParts } from './mail-parts';
import { Issue } from './provider';
import { toBase64 } from './seal';
import { emailAddress } from './access';

type Grant = { client_id: string; client_secret: string; refresh_token: string };
export function parseGmail(raw: string): Grant {
  try {
    const { client_id, client_secret, refresh_token } = JSON.parse(raw);
    if (
      [client_id, client_secret, refresh_token].every((x) => typeof x === 'string' && /^[!-~]+$/.test(x)) &&
      /^[\w.-]+\.apps\.googleusercontent\.com$/.test(client_id)
    )
      return { client_id, client_secret, refresh_token };
  } catch {}
  throw new Issue(400, '请导入 Gmail 发信授权文件。');
}
export async function refreshGmail(grant: Grant) {
  try {
    const r = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(15000),
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ ...grant, grant_type: 'refresh_token' }).toString(),
    });
    const t: any = await r.json();
    if (
      r.ok &&
      t.scope === 'https://www.googleapis.com/auth/gmail.send' &&
      typeof t.access_token === 'string' &&
      t.access_token &&
      t.expires_in > 0
    )
      return t.access_token as string;
  } catch {}
  throw new Issue(400, 'Gmail 授权无效或已过期，请重新授予仅发信权限。');
}
const utf8 = new TextEncoder();
function encode(s: string) {
  const v = toBase64(utf8.encode(s)).replaceAll('-', '+').replaceAll('_', '/');
  return v.padEnd(Math.ceil(v.length / 4) * 4, '=');
}
export function mime(from: string, to: string, subject: string, text: string, id: string, html?: string) {
  const chunks = subject.replace(/[\r\n]/g, ' ').match(/.{1,11}/gu) || [''];
  const headers = [
    'From: ' + emailAddress(from),
    'To: ' + emailAddress(to),
    'Date: ' + new Date().toUTCString(),
    'Message-ID: <' + id + '@' + from.split('@')[1] + '>',
    'Subject: ' + chunks.map((s) => '=?UTF-8?B?' + encode(s) + '?=').join('\r\n '),
    'MIME-Version: 1.0',
    mailParts(text, html),
  ];
  return toBase64(utf8.encode(headers.join('\r\n')));
}
export async function sendGmail(
  grant: Grant,
  from: string,
  to: string,
  subject: string,
  text: string,
  id: string,
  html?: string,
  dispatch?: () => Promise<void>,
) {
  const raw = mime(from, to, subject, text, id, html);
  const token = await refreshGmail(grant);
  await dispatch?.();
  try {
    const r = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(18000),
      headers: { Authorization: 'Bearer ' + token, 'content-type': 'application/json' },
      body: JSON.stringify({ raw }),
    });
    if (!r.ok)
      throw Object.assign(new Issue(502, 'Gmail API 返回 HTTP ' + r.status + '，请检查发信权限与配额。'), {
        rejected: r.status < 500 && r.status !== 408,
      });
    if (((await r.json()) as any).id) return { accepted: true };
  } catch (e) {
    if (e instanceof Issue) throw e;
  }
  throw new Issue(502, '未确认 Gmail 发送结果，请检查已发送邮件，避免重复。');
}
