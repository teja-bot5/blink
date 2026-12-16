import { readFileSync, writeFileSync } from 'node:fs';
import { ApkSigner, SigningKey } from 'apk_sign_ts';
const key = process.env.BLINK_KEY_PEM || readFileSync('keys/key.pem', 'utf8');
const cert = process.env.BLINK_CERT_PEM || readFileSync('keys/cert.pem', 'utf8');
const apk = new Uint8Array(readFileSync('aligned.apk'));
const r = await new ApkSigner({ signingKey: SigningKey.fromPEM(key, cert) }).sign(apk);
writeFileSync('Blink.apk', r.signedApk); console.log('signed Blink.apk', r.signedApk.length, 'bytes');
