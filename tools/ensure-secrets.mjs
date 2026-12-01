import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { randomBytes } from 'node:crypto';

const dataDir = process.env.DATA_DIR || resolve(process.cwd(), 'data');
const secretsFile = join(dataDir, 'secrets.env');

function parse(text) {
  const values = {};
  for (const line of text.split(/\r?\n/)) {
    const match = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (match) values[match[1]] = match[2];
  }
  return values;
}

function readSecretFile() {
  try {
    return existsSync(secretsFile) ? parse(readFileSync(secretsFile, 'utf8')) : {};
  } catch {
    return {};
  }
}

function generate() {
  return randomBytes(32).toString('base64');
}

const envKey = (process.env.APP_ENCRYPTION_KEY || '').trim();
const envSecret = (process.env.AUTH_SESSION_SECRET || '').trim();
let values = readSecretFile();

const appKey = envKey || (values.APP_ENCRYPTION_KEY || '').trim();
const authSecret = envSecret || (values.AUTH_SESSION_SECRET || '').trim();

// 默认不加密：APP_ENCRYPTION_KEY 为空时直接存明文；已有的密钥保持原样以兼容旧数据。
if (appKey) process.env.APP_ENCRYPTION_KEY = appKey;
else delete process.env.APP_ENCRYPTION_KEY;

if (authSecret) {
  process.env.AUTH_SESSION_SECRET = authSecret;
} else {
  const generated = generate();
  const lines = [];
  if (appKey) lines.push(`APP_ENCRYPTION_KEY=${appKey}`);
  lines.push(`AUTH_SESSION_SECRET=${generated}`);
  const content = `${lines.join('\n')}\n`;

  mkdirSync(dataDir, { recursive: true });
  try {
    writeFileSync(secretsFile, content, { mode: 0o600, flag: 'wx' });
    console.log(`[secrets] generated ${secretsFile}`);
    process.env.AUTH_SESSION_SECRET = generated;
  } catch (error) {
    if (error?.code !== 'EEXIST') throw error;
    values = readSecretFile();
    process.env.AUTH_SESSION_SECRET = values.AUTH_SESSION_SECRET || generated;
    const persistedKey = (values.APP_ENCRYPTION_KEY || '').trim();
    if (persistedKey) process.env.APP_ENCRYPTION_KEY = persistedKey;
    else delete process.env.APP_ENCRYPTION_KEY;
  }
}
