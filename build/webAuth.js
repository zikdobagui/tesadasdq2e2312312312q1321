"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.WEB_PASSWORD_MAX_LENGTH = exports.WEB_PASSWORD_MIN_LENGTH = void 0;
exports.validateWebPassword = validateWebPassword;
exports.hashWebPassword = hashWebPassword;
exports.verifyWebPassword = verifyWebPassword;
exports.createWebSessionToken = createWebSessionToken;
exports.readWebSessionToken = readWebSessionToken;
exports.passwordVersion = passwordVersion;
exports.isLoginLocked = isLoginLocked;
exports.registerLoginFailure = registerLoginFailure;
exports.clearLoginFailures = clearLoginFailures;
const node_crypto_1 = require("node:crypto");
const config_1 = require("./config");
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_FAILED_ATTEMPTS = 5;
const LOCK_WINDOW_MS = 15 * 60 * 1000;
exports.WEB_PASSWORD_MIN_LENGTH = 6;
exports.WEB_PASSWORD_MAX_LENGTH = 64;
function validateWebPassword(password) {
    if (password.length < exports.WEB_PASSWORD_MIN_LENGTH) {
        return `A senha precisa ter pelo menos ${exports.WEB_PASSWORD_MIN_LENGTH} caracteres.`;
    }
    if (password.length > exports.WEB_PASSWORD_MAX_LENGTH) {
        return `A senha pode ter no máximo ${exports.WEB_PASSWORD_MAX_LENGTH} caracteres.`;
    }
    if (/\s/.test(password)) {
        return "A senha não pode conter espaços.";
    }
    return null;
}
function hashWebPassword(password) {
    const salt = (0, node_crypto_1.randomBytes)(16);
    const hash = (0, node_crypto_1.scryptSync)(password, salt, 64);
    return `scrypt$${salt.toString("hex")}$${hash.toString("hex")}`;
}
function verifyWebPassword(password, stored) {
    if (!stored) {
        return false;
    }
    const [scheme, saltHex, hashHex] = stored.split("$");
    if (scheme !== "scrypt" || !saltHex || !hashHex) {
        return false;
    }
    const expected = Buffer.from(hashHex, "hex");
    const actual = (0, node_crypto_1.scryptSync)(password, Buffer.from(saltHex, "hex"), expected.length);
    return (0, node_crypto_1.timingSafeEqual)(actual, expected);
}
function sessionSecret() {
    return (0, node_crypto_1.createHmac)("sha256", "TerrorPayWebSession").update(config_1.appConfig.BOT_TOKEN).digest();
}
function sign(payload) {
    return (0, node_crypto_1.createHmac)("sha256", sessionSecret()).update(payload).digest("base64url");
}
/**
 * Token de sessão web: `<telegramId>.<expiraEm>.<versaoSenha>.<assinatura>`.
 * A versão da senha (trecho do hash) invalida sessões antigas quando a senha muda.
 */
function createWebSessionToken(telegramId, passwordHash) {
    const expiresAt = Date.now() + SESSION_TTL_MS;
    const payload = `${telegramId}.${expiresAt}.${passwordVersion(passwordHash)}`;
    return `${payload}.${sign(payload)}`;
}
function readWebSessionToken(token) {
    const parts = token.split(".");
    if (parts.length !== 4) {
        return null;
    }
    const [rawId, rawExpires, version, signature] = parts;
    const payload = `${rawId}.${rawExpires}.${version}`;
    const expected = Buffer.from(sign(payload));
    const provided = Buffer.from(signature);
    if (expected.length !== provided.length || !(0, node_crypto_1.timingSafeEqual)(expected, provided)) {
        return null;
    }
    const telegramId = Number(rawId);
    const expiresAt = Number(rawExpires);
    if (!Number.isSafeInteger(telegramId) || !Number.isFinite(expiresAt) || expiresAt < Date.now()) {
        return null;
    }
    return { telegramId, passwordVersion: version };
}
function passwordVersion(passwordHash) {
    return (0, node_crypto_1.createHmac)("sha256", sessionSecret()).update(passwordHash).digest("hex").slice(0, 16);
}
const failedAttempts = new Map();
function isLoginLocked(key) {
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
function registerLoginFailure(key) {
    const now = Date.now();
    const entry = failedAttempts.get(key);
    if (!entry || now - entry.firstAt > LOCK_WINDOW_MS) {
        failedAttempts.set(key, { count: 1, firstAt: now });
        return;
    }
    entry.count += 1;
}
function clearLoginFailures(key) {
    failedAttempts.delete(key);
}
