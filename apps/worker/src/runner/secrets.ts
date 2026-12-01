import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

function key(): Buffer | null {
  const raw = (process.env.APP_ENCRYPTION_KEY || '').trim();
  if (!raw) return null;
  const decoded = Buffer.from(raw, 'base64');
  if (decoded.length !== 32) throw new Error('APP_ENCRYPTION_KEY 必须是 32 字节 base64');
  return decoded;
}

export function encryptSecret(value: string): string {
  const secret = key();
  if (!secret) return value;
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', secret, iv);
  const encrypted = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
  return `v1:${iv.toString('base64')}:${cipher.getAuthTag().toString('base64')}:${encrypted.toString('base64')}`;
}

export function decryptSecret(value: string): string {
  if (!value.startsWith('v1:')) return value;
  const secret = key();
  if (!secret) {
    throw new Error('检测到加密数据，但未配置 APP_ENCRYPTION_KEY，无法解密');
  }
  const [version, iv, tag, encrypted] = value.split(':');
  if (version !== 'v1' || !iv || !tag || !encrypted) {
    throw new Error('invalid encrypted value');
  }
  const decipher = createDecipheriv('aes-256-gcm', secret, Buffer.from(iv, 'base64'));
  decipher.setAuthTag(Buffer.from(tag, 'base64'));
  return Buffer.concat([
    decipher.update(Buffer.from(encrypted, 'base64')),
    decipher.final(),
  ]).toString('utf8');
}
