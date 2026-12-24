"use strict";
/* ---------- Telefon bildirimleri (Web Push) ----------
   Dış paket kullanmadan standart Web Push: VAPID imzası (RFC 8292, ES256) ve içerik şifrelemesi (RFC 8291, aes128gcm).
   Android'de Chrome/Firefox, iPhone'da ana ekrana eklenmiş uygulama (iOS 16.4+) bildirimi alır. */
const crypto = require("crypto");
const https = require("https");

const b64u = b => Buffer.from(b).toString("base64url");
const ub = s => Buffer.from(String(s), "base64url");

function genKeys() {
  const k = crypto.generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const j = k.privateKey.export({ format: "jwk" });
  return { d: j.d, x: j.x, y: j.y, at: Date.now() };
}
function pubKey(v) { return b64u(Buffer.concat([Buffer.from([4]), ub(v.x), ub(v.y)])); }
function jwt(v, aud, sub) {
  const h = b64u(JSON.stringify({ typ: "JWT", alg: "ES256" }));
  const c = b64u(JSON.stringify({ aud, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub }));
  const key = crypto.createPrivateKey({ key: { kty: "EC", crv: "P-256", d: v.d, x: v.x, y: v.y }, format: "jwk" });
  const s = crypto.sign("sha256", Buffer.from(h + "." + c), { key, dsaEncoding: "ieee-p1363" });
  return h + "." + c + "." + b64u(s);
}
const hmac = (k, d) => crypto.createHmac("sha256", k).update(d).digest();
// RFC 8291: tek kayıt, dolgu yok. t (yalnızca test): sabit gönderen anahtarı ve tuz
function encrypt(p256dh, auth, payload, t) {
  const ua = ub(p256dh), au = ub(auth);
  const ecdh = crypto.createECDH("prime256v1");
  if (t && t.priv) ecdh.setPrivateKey(ub(t.priv)); else ecdh.generateKeys();
  const asPub = ecdh.getPublicKey(), shared = ecdh.computeSecret(ua);
  const salt = t && t.salt ? ub(t.salt) : crypto.randomBytes(16);
  const ikm = hmac(hmac(au, shared), Buffer.concat([Buffer.from("WebPush: info\0"), ua, asPub, Buffer.from([1])]));
  const prk = hmac(salt, ikm);
  const cek = hmac(prk, Buffer.from("Content-Encoding: aes128gcm\0\x01")).subarray(0, 16);
  const nonce = hmac(prk, Buffer.from("Content-Encoding: nonce\0\x01")).subarray(0, 12);
  const c = crypto.createCipheriv("aes-128-gcm", cek, nonce);
  const ct = Buffer.concat([c.update(Buffer.concat([Buffer.from(payload), Buffer.from([2])])), c.final(), c.getAuthTag()]);
  const hdr = Buffer.alloc(21); salt.copy(hdr, 0); hdr.writeUInt32BE(4096, 16); hdr[20] = 65;
  return Buffer.concat([hdr, asPub, ct]);
}
// sonuç: HTTP durum kodu (201 gönderildi; 404/410 abonelik artık yok; 0 ağ hatası)
function send(v, sub, payload, subject) {
  return new Promise(done => {
    let u;
    try { u = new URL(sub.endpoint); } catch (e) { return done(410); }
    if (u.protocol !== "https:") return done(410);
    let body;
    try { body = encrypt(sub.p256dh, sub.auth, JSON.stringify(payload)); } catch (e) { return done(410); }
    const req = https.request(u, {
      method: "POST", timeout: 15000,
      headers: { TTL: "3600", Urgency: "high", "Content-Encoding": "aes128gcm", "Content-Type": "application/octet-stream", "Content-Length": body.length,
        Authorization: "vapid t=" + jwt(v, u.origin, subject) + ", k=" + pubKey(v) }
    }, r => { r.resume(); done(r.statusCode); });
    req.on("timeout", () => req.destroy());
    req.on("error", () => done(0));
    req.end(body);
  });
}
module.exports = { genKeys, pubKey, jwt, encrypt, send };
