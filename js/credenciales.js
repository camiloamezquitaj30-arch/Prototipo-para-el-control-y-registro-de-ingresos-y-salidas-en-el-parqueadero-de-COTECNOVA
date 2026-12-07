'use strict';

/* Demostración local: el emisor y el verificador comparten una clave en este navegador. */
const Credentials = (() => {
  const utf8 = new TextEncoder();
  const encode = bytes => btoa(String.fromCharCode(...new Uint8Array(bytes)))
    .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const decode = value => Uint8Array.from(atob(value.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
  const random = count => crypto.getRandomValues(new Uint8Array(count));
  let imported;
  let keyData;
  function key(secret) {
    if (secret !== keyData) {
      imported = crypto.subtle.importKey('raw', decode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
      keyData = secret;
    }
    return imported;
  }
  async function issue(secret, id = encode(random(12))) {
    const signature = await crypto.subtle.sign('HMAC', await key(secret), utf8.encode('COTECNOVA-QR-v2:' + id));
    return id + '.' + encode(signature);
  }
  async function authentic(secret, value) {
    if (!/^[A-Za-z0-9_-]{16}\.[A-Za-z0-9_-]{43}$/.test(value)) return false;
    const [id, sig] = value.split('.');
    return encode(decode(sig)) === sig
      && await crypto.subtle.verify('HMAC', await key(secret), decode(sig), utf8.encode('COTECNOVA-QR-v2:' + id));
  }
  async function password(password, salt = encode(random(16))) {
    const input = await crypto.subtle.importKey('raw', utf8.encode(password), 'PBKDF2', false, ['deriveBits']);
    const digest = await crypto.subtle.deriveBits({
      name: 'PBKDF2', salt: decode(salt), iterations: 120000, hash: 'SHA-256',
    }, input, 256);
    return { salt, hash: encode(digest) };
  }
  return { issue, authentic, password, secret: () => encode(random(32)) };
})();
