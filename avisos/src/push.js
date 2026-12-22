// Web Push: cifra a mensagem (RFC 8291) e assina o pedido (VAPID, RFC 8292), só com a criptografia do próprio Worker.
const enc = new TextEncoder();
export const b64u = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
export const unb64u = (s) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
const cat = (...a) => { const o = new Uint8Array(a.reduce((n, x) => n + x.length, 0)); let i = 0; for (const x of a) { o.set(x, i); i += x.length; } return o; };
const EC = { name: "ECDH", namedCurve: "P-256" };
const DSA = { name: "ECDSA", namedCurve: "P-256" };

export async function newVapid() {
  const k = await crypto.subtle.generateKey(DSA, true, ["sign", "verify"]);
  return { pub: b64u(await crypto.subtle.exportKey("raw", k.publicKey)), jwk: await crypto.subtle.exportKey("jwk", k.privateKey) };
}

export async function vapidToken(vapid, origin, site, now = Date.now()) {
  const part = (o) => b64u(enc.encode(JSON.stringify(o)));
  const body = `${part({ typ: "JWT", alg: "ES256" })}.${part({ aud: origin, exp: Math.floor(now / 1000) + 12 * 3600, sub: site })}`;
  const key = await crypto.subtle.importKey("jwk", vapid.jwk, DSA, false, ["sign"]);
  return `${body}.${b64u(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, enc.encode(body)))}`;
}

async function hkdf(salt, ikm, info, len) {
  const k = await crypto.subtle.importKey("raw", ikm, "HKDF", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info }, k, len * 8));
}

export async function encrypt(keys, text) {
  const ua = unb64u(keys.p256dh);
  const mine = await crypto.subtle.generateKey(EC, true, ["deriveBits"]);
  const pub = new Uint8Array(await crypto.subtle.exportKey("raw", mine.publicKey));
  const uaKey = await crypto.subtle.importKey("raw", ua, EC, false, []);
  const secret = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: uaKey }, mine.privateKey, 256));
  const ikm = await hkdf(unb64u(keys.auth), secret, cat(enc.encode("WebPush: info\0"), ua, pub), 32);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(salt, ikm, enc.encode("Content-Encoding: aes128gcm\0"), 16);
  const nonce = await hkdf(salt, ikm, enc.encode("Content-Encoding: nonce\0"), 12);
  const aes = await crypto.subtle.importKey("raw", cek, "AES-GCM", false, ["encrypt"]);
  const data = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce }, aes, cat(enc.encode(text), new Uint8Array([2]))));
  return cat(salt, new Uint8Array([0, 0, 16, 0, pub.length]), pub, data);
}

// Só os serviços de aviso dos navegadores: sem isto, qualquer um poderia usar o Worker para chamar outros sites.
export function pushHost(endpoint) {
  try {
    const u = new URL(endpoint);
    return u.protocol === "https:" && !u.port && /(^|\.)(push\.apple\.com|fcm\.googleapis\.com|push\.services\.mozilla\.com|notify\.windows\.com)$/.test(u.hostname) ? u.origin : null;
  } catch { return null; }
}

export async function send(sub, message, ttl, vapid, token) {
  const r = await fetch(sub.endpoint, {
    method: "POST",
    headers: { TTL: String(ttl), Urgency: "high", "Content-Encoding": "aes128gcm", "Content-Type": "application/octet-stream", Authorization: `vapid t=${token}, k=${vapid.pub}` },
    body: await encrypt(sub.keys, JSON.stringify(message)),
    signal: AbortSignal.timeout(10e3),
  });
  if (!r.ok) console.log("push", r.status, (await r.text()).slice(0, 200)); else await r.body?.cancel();
  return r.status;
}
