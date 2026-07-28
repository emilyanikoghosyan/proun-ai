import crypto from 'node:crypto';

try {
  const c = crypto.webcrypto || crypto;
  if (!globalThis.crypto) globalThis.crypto = c;
  if (!global.crypto) global.crypto = c;
} catch (_e) {}
