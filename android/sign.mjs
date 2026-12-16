import { readFileSync, writeFileSync } from 'node:fs';
import { ApkSigner, SigningKey } from '/home/claude/tools/node_modules/apk_sign_ts/dist/index.js';
const apk = new Uint8Array(readFileSync('aligned.apk'));
// apk_sign_ts expects PKCS#8 / standard PEM
const signer = new ApkSigner({ signingKey: SigningKey.fromPEM(readFileSync('keys/key.pem','utf8'), readFileSync('keys/cert.pem','utf8')) });
const r = await signer.sign(apk);
writeFileSync('Blink.apk', r.signedApk); console.log('signed', r.signedApk.length, Object.keys(r));
