import { createHmac, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { appConfig } from "./config";

const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_FAILED_ATTEMPTS = 5;
const LOCK_WINDOW_MS = 15 * 60 * 1000;

export const WEB_PASSWORD_MIN_LENGTH = 6;
export const WEB_PASSWORD_MAX_LENGTH = 64;

export function validateWebPassword(password: string): string | null {
  if (password.length < WEB_PASSWORD_MIN_LENGTH) {
    return `A senha precisa ter pelo menos ${WEB_PASSWORD_MIN_LENGTH} caracteres.`;
  }
  if (password.length > WEB_PASSWORD_MAX_LENGTH) {
    return `A senha pode ter no máximo ${WEB_PASSWORD_MAX_LENGTH} caracteres.`;
  }
  if (/\s/.test(password)) {
    return "A senha não pode conter espaços.";
  }
  return null;
}

export function hashWebPassword(password: string): string {
  const salt = randomBytes(16);
  const hash = scryptSync(password, salt, 64);
  return `scrypt$${salt.toString("hex")}$${hash.toString("hex")}`;
}

export function verifyWebPassword(password: string, stored: string | null): boolean {
  if (!stored) {
    return false;
  }
  const [scheme, saltHex, hashHex] = stored.split("$");
  if (scheme !== "scrypt" || !saltHex || !hashHex) {
    return false;
  }
  const expected = Buffer.from(hashHex, "hex");
  const actual = scryptSync(password, Buffer.from(saltHex, "hex"), expected.length);
  return timingSafeEqual(actual, expected);
}

function sessionSecret(): Buffer {
  return createHmac("sha256", "TerrorPayWebSession").update(appConfig.BOT_TOKEN).digest();
}

function sign(payload: string): string {
  return createHmac("sha256", sessionSecret()).update(payload).digest("base64url");
}

/**
 * Token de sessão web: `<telegramId>.<expiraEm>.<versaoSenha>.<assinatura>`.
 * A versão da senha (trecho do hash) invalida sessões antigas quando a senha muda.
 */
export function createWebSessionToken(telegramId: number, passwordHash: string): string {
  const expiresAt = Date.now() + SESSION_TTL_MS;
  const payload = `${telegramId}.${expiresAt}.${passwordVersion(passwordHash)}`;
  return `${payload}.${sign(payload)}`;
}

export function readWebSessionToken(token: string): { telegramId: number; passwordVersion: string } | null {
  const parts = token.split(".");
  if (parts.length !== 4) {
    return null;
  }
  const [rawId, rawExpires, version, signature] = parts;
  const payload = `${rawId}.${rawExpires}.${version}`;
  const expected = Buffer.from(sign(payload));
  const provided = Buffer.from(signature);
  if (expected.length !== provided.length || !timingSafeEqual(expected, provided)) {
    return null;
  }
  const telegramId = Number(rawId);
  const expiresAt = Number(rawExpires);
  if (!Number.isSafeInteger(telegramId) || !Number.isFinite(expiresAt) || expiresAt < Date.now()) {
    return null;
  }
  return { telegramId, passwordVersion: version };
}

export function passwordVersion(passwordHash: string): string {
  return createHmac("sha256", sessionSecret()).update(passwordHash).digest("hex").slice(0, 16);
}

const failedAttempts = new Map<string, { count: number; firstAt: number }>();

export function isLoginLocked(key: string): boolean {
  const entry = failedAttempts.get(key);
  if (!entry) {
    return false;
  }
  if (Date.now() - entry.firstAt > LOCK_WINDOW_MS) {
    failedAttempts.delete(key);
    return false;
  }
  return entry.count >= MAX_FAILED_ATTEMPTS;
}

export function registerLoginFailure(key: string): void {
  const now = Date.now();
  const entry = failedAttempts.get(key);
  if (!entry || now - entry.firstAt > LOCK_WINDOW_MS) {
    failedAttempts.set(key, { count: 1, firstAt: now });
    return;
  }
  entry.count += 1;
}

export function clearLoginFailures(key: string): void {
  failedAttempts.delete(key);
}
