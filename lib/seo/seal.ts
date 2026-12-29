// All keys and nonces are generated with the platform Web Crypto API.
const utf8 = new TextEncoder();
export function toBase64(bytes: Uint8Array) {
  let binary = '';
  for (let n = 0; n < bytes.length; n += 8192) binary += String.fromCharCode(...bytes.subarray(n, n + 8192));
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}
export function bytesOf(input: string) {
  if (!input || !/^[\w-]+$/.test(input)) throw new Error('无效的密钥或报告。');
  return Uint8Array.from(atob(input.replaceAll('-', '+').replaceAll('_', '/')), (x) => x.charCodeAt(0));
}
export const randomSecret = () => toBase64(crypto.getRandomValues(new Uint8Array(32)));
export async function lock(value: unknown, secret: string, context: string) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await crypto.subtle.importKey('raw', bytesOf(secret), 'AES-GCM', false, ['encrypt']);
  const sealed = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: utf8.encode(context) },
    key,
    utf8.encode(JSON.stringify(value)),
  );
  return ['v1', toBase64(iv), toBase64(new Uint8Array(sealed))].join('.');
}
export async function unlock(encoded: string, secret: string, context: string) {
  const [v, iv, data] = encoded.split('.');
  if (v !== 'v1') throw Error('不支持的版本。');
  const key = await crypto.subtle.importKey('raw', bytesOf(secret), 'AES-GCM', false, ['decrypt']);
  const plain = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: bytesOf(iv), additionalData: utf8.encode(context) },
    key,
    bytesOf(data),
  );
  return JSON.parse(new TextDecoder().decode(plain));
}
