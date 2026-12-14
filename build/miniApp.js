"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.registerMiniAppRoutes = registerMiniAppRoutes;
const node_crypto_1 = require("node:crypto");
const config_1 = require("./config");
const repositories_1 = require("./repositories");
const terrorPayService_1 = require("./services/terrorPayService");
const webAuth_1 = require("./webAuth");
function verifyTelegramInitData(initData) {
    const params = new URLSearchParams(initData);
    const hash = params.get("hash");
    const rawUser = params.get("user");
    if (!hash || !rawUser) {
        return null;
    }
    params.delete("hash");
    const dataCheckString = [...params.entries()]
        .sort(([left], [right]) => left.localeCompare(right))
        .map(([key, value]) => `${key}=${value}`)
        .join("\n");
    const secret = (0, node_crypto_1.createHmac)("sha256", "WebAppData")
        .update(config_1.appConfig.BOT_TOKEN)
        .digest();
    const calculatedHash = (0, node_crypto_1.createHmac)("sha256", secret)
        .update(dataCheckString)
        .digest("hex");
    const provided = Buffer.from(hash, "hex");
    const calculated = Buffer.from(calculatedHash, "hex");
    if (provided.length !== calculated.length || !(0, node_crypto_1.timingSafeEqual)(provided, calculated)) {
        return null;
    }
    try {
        const user = JSON.parse(rawUser);
        return Number.isFinite(user.id) ? user : null;
    }
    catch {
        return null;
    }
}
function getInitDataFromRequest(req) {
    const auth = req.header("authorization") ?? "";
    if (/^tma\s+/i.test(auth)) {
        return auth.replace(/^tma\s+/i, "").trim();
    }
    return typeof req.query.initData === "string" ? req.query.initData : "";
}
function resolveWebSessionUser(req) {
    const auth = req.header("authorization") ?? "";
    if (!/^web\s+/i.test(auth)) {
        return null;
    }
    const session = (0, webAuth_1.readWebSessionToken)(auth.replace(/^web\s+/i, "").trim());
    if (!session) {
        return null;
    }
    const user = repositories_1.repositories.getUserByTelegramId(session.telegramId);
    const passwordHash = user ? repositories_1.repositories.getWebPasswordHash(user.id) : null;
    // Senha trocada ou removida pelo bot encerra as sessões antigas.
    if (!user || !passwordHash || (0, webAuth_1.passwordVersion)(passwordHash) !== session.passwordVersion || user.isBlocked) {
        return null;
    }
    return user;
}
function resolveMiniAppUser(req) {
    const verifiedUser = verifyTelegramInitData(getInitDataFromRequest(req));
    if (verifiedUser) {
        const fullName = [verifiedUser.first_name, verifiedUser.last_name]
            .map((value) => value?.trim())
            .filter(Boolean)
            .join(" ");
        return {
            telegramId: verifiedUser.id,
            username: verifiedUser.username ?? null,
            displayName: fullName || verifiedUser.username || null,
            photoUrl: verifiedUser.photo_url ?? null,
            verified: true,
        };
    }
    const baseUrl = config_1.appConfig.BASE_URL.toLowerCase();
    const allowLocalPreview = baseUrl.includes("127.0.0.1") || baseUrl.includes("localhost");
    const telegramId = Number(req.query.telegram_id);
    if (allowLocalPreview && Number.isFinite(telegramId)) {
        return {
            telegramId,
            username: null,
            displayName: "Cliente TerrorPay",
            photoUrl: null,
            verified: false,
        };
    }
    return null;
}
function depositStatusLabel(status) {
    const labels = {
        COMPLETO: "Aprovado",
        PENDENTE: "Pendente",
        QUEUED: "Processando",
        EXPIRADO: "Expirado",
        CANCELADO: "Cancelado",
        FALHA: "Falhou",
    };
    return labels[String(status).toUpperCase()] ?? status;
}
function withdrawStatusLabel(status) {
    const labels = {
        COMPLETO: "Aprovado",
        AGUARDANDO_APROVACAO: "Em analise",
        APROVANDO: "Enviando",
        PENDENTE: "Pendente",
        PENDING: "Pendente",
        QUEUED: "Processando",
        CANCELADO: "Cancelado",
        FALHA: "Falhou",
        FALHA_REEMBOLSADA: "Estornado",
        REJEITADO: "Rejeitado",
    };
    return labels[String(status).toUpperCase()] ?? status;
}
function buildAffiliateLink(telegramId) {
    const botUsername = repositories_1.repositories.getSetting("botUsername")?.trim();
    if (!botUsername) {
        return null;
    }
    return `https://t.me/${botUsername.replace(/^@/, "")}?start=ref_${telegramId}`;
}
function isValidCpf(value) {
    const digits = value.replace(/\D/g, "");
    if (!/^\d{11}$/.test(digits) || /^(\d)\1{10}$/.test(digits)) {
        return false;
    }
    let sum = 0;
    for (let index = 0; index < 9; index++) {
        sum += Number(digits[index]) * (10 - index);
    }
    let remainder = (sum * 10) % 11;
    if (remainder === 10)
        remainder = 0;
    if (remainder !== Number(digits[9]))
        return false;
    sum = 0;
    for (let index = 0; index < 10; index++) {
        sum += Number(digits[index]) * (11 - index);
    }
    remainder = (sum * 10) % 11;
    if (remainder === 10)
        remainder = 0;
    return remainder === Number(digits[10]);
}
function detectPixKeyType(pixKeyRaw) {
    const pixKey = pixKeyRaw.trim();
    const digits = pixKey.replace(/\D/g, "");
    if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(pixKey)) {
        return "EMAIL";
    }
    if (digits.length === 14 && /^\d{14}$/.test(digits)) {
        return "CNPJ";
    }
    if (digits.length >= 10 && digits.length <= 13) {
        return digits.length === 11 && isValidCpf(digits) ? "CPF" : "TELEFONE";
    }
    return "CHAVE_ALEATORIA";
}
function maskPixKeyForApp(pixKey) {
    const trimmed = pixKey.trim();
    if (trimmed.length <= 8) {
        return trimmed;
    }
    return `${trimmed.slice(0, 4)}...${trimmed.slice(-4)}`;
}
function resolveMiniAppUserRecord(req) {
    const webUser = resolveWebSessionUser(req);
    if (webUser) {
        return {
            user: webUser,
            displayName: webUser.fullName || webUser.username || null,
            photoUrl: null,
            verified: true,
        };
    }
    const resolved = resolveMiniAppUser(req);
    if (!resolved) {
        return null;
    }
    return {
        user: repositories_1.repositories.upsertUser(resolved.telegramId, resolved.username, "client"),
        displayName: resolved.displayName,
        photoUrl: resolved.photoUrl,
        verified: resolved.verified,
    };
}
function miniAppHtml() {
    return `<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
  <title>TerrorPay</title>
  <script src="https://telegram.org/js/telegram-web-app.js"></script>
  <style>
    :root { color-scheme:dark; --bg:#0c1015; --panel:#151b23; --panel-2:#1c2530; --text:#f2f5f8; --muted:#a1adbb; --line:#28323e; --accent:#c5f277; --danger:#ff9a9e; font-family:Inter,ui-sans-serif,system-ui,-apple-system,"Segoe UI",sans-serif; }
    * { box-sizing:border-box; } body { margin:0; background:var(--bg); color:var(--text); min-height:100vh; }
    button,input,select { font:inherit; } button { cursor:pointer; } button:disabled { opacity:.55; cursor:wait; }
    button,a,input,select { -webkit-tap-highlight-color:transparent; } :focus-visible { outline:3px solid var(--accent); outline-offset:4px; }
    button { transition:background .18s,transform .18s; } button:active { transform:scale(.98); } button:hover { filter:brightness(1.08); }
    h1,h2,p { margin:0; } h1 { font-size:20px; letter-spacing:-.6px; } h2 { font-size:17px; letter-spacing:-.3px; }
    .shell { width:min(1080px,100%); margin:auto; padding:calc(24px + env(safe-area-inset-top)) 24px calc(36px + env(safe-area-inset-bottom)); }
    .topbar { display:flex; align-items:center; justify-content:space-between; gap:16px; margin-bottom:28px; }
    .brand { display:flex; align-items:center; gap:10px; font-weight:800; font-size:20px; letter-spacing:-.7px; }
    .brand-mark { display:grid; place-items:center; width:36px; height:36px; border-radius:11px; color:#142008; background:var(--accent); font-size:22px; }
    .eyebrow { font-size:11px; text-transform:uppercase; letter-spacing:1.6px; color:var(--muted); font-weight:650; }
    .subtitle,.muted { color:var(--muted); font-size:13px; line-height:1.5; } .subtitle { margin-top:6px; }
    .pill { display:inline-flex; align-items:center; font-size:11px; color:var(--muted); gap:6px; }
    .status-dot { display:inline-block; width:6px; height:6px; border-radius:50%; background:#b7ed79; flex-shrink:0; }
    .dashboard { display:grid; grid-template-columns:minmax(0,1.3fr) minmax(0,1fr); gap:20px; margin:22px 0; }
    .hero { background:var(--accent); color:#18240d; padding:26px; border-radius:24px; position:relative; overflow:hidden; }
    .hero-top { display:flex; justify-content:space-between; gap:12px; align-items:center; }
    .hero .balance-label { color:#41572a; font-size:13px; } .balance { font-size:clamp(32px,5vw,48px); font-weight:650; letter-spacing:-2px; margin-top:10px; font-variant-numeric:tabular-nums; }
    .hero-note .pill { color:#304b17; border:1px solid #809f52; padding:6px 9px; border-radius:30px; } .hero .status-dot { background:#375917; }
    .hero-grid { display:grid; grid-template-columns:1fr 1fr; gap:18px; border-top:1px solid #9bbf61; margin-top:28px; padding-top:18px; }
    .hero .metric { padding:0; background:none; border:0; } .hero .metric span { color:#41572a; } .hero .metric strong { color:#18240d; }
    .metric { min-width:0; background:var(--panel-2); border:1px solid var(--line); border-radius:14px; padding:16px; }
    .metric span { font-size:12px; } .metric strong { display:block; font-size:19px; font-weight:650; margin-top:6px; overflow-wrap:anywhere; }
    .quick { display:grid; grid-template-columns:1fr 1fr; gap:10px; } .action { border:1px solid var(--line); border-radius:18px; padding:16px; text-align:left; background:var(--panel); color:var(--text); min-width:0; min-height:102px; }
    .action-icon { width:32px; height:32px; display:grid; place-items:center; background:#283624; color:var(--accent); border-radius:10px; font-size:22px; margin-bottom:12px; }
    .action b { display:block; font-size:14px; font-weight:600; } .action small { display:block; font-size:11px; color:var(--muted); margin-top:4px; line-height:1.4; }
    .section-label { font-size:13px; color:var(--muted); margin:28px 0 12px; }
    .profile-card { display:flex; align-items:center; gap:12px; } .profile-main { min-width:0; } .profile-main strong { font-size:18px; font-weight:600; overflow-wrap:anywhere; } .profile-main span { display:block; color:var(--muted); font-size:12px; margin-top:4px; }
    .avatar { width:44px; height:44px; border-radius:50%; background:var(--panel-2); color:var(--accent); display:grid; place-items:center; flex-shrink:0; overflow:hidden; font-weight:650; } .avatar img { width:100%; height:100%; object-fit:cover; }
    .panel { background:var(--panel); border:1px solid var(--line); border-radius:20px; overflow:hidden; } .panel-head { display:flex; justify-content:space-between; align-items:center; gap:12px; padding:20px; border-bottom:1px solid var(--line); }
    .panel-head h2 { font-size:15px; } .text-button { border:0; background:transparent; color:var(--accent); font-size:12px; min-height:44px; padding:8px; }
    .grid { display:grid; grid-template-columns:minmax(0,1.6fr) minmax(0,1fr); gap:20px; } .list { display:grid; }
    .item { display:grid; grid-template-columns:38px minmax(0,1fr) auto; align-items:center; gap:12px; padding:17px 20px; border-bottom:1px solid var(--line); } .item:last-child { border-bottom:0; } .item-icon { width:36px; height:36px; display:grid; place-items:center; border-radius:50%; background:#24352a; color:#b7ed79; font-size:20px; } .item-icon.out { color:#e8c9a2; background:#372e26; }
    .item:not(:has(.item-icon)) { grid-template-columns:minmax(0,1fr) auto; }
    .item-title { font-size:13px; font-weight:550; } .item-sub,.status { font-size:11px; color:var(--muted); margin-top:5px; line-height:1.5; } .amount { font-size:13px; font-weight:600; font-variant-numeric:tabular-nums; } .positive { color:#c5f277; } .negative { color:var(--text); }
    .status[data-status="COMPLETO"] { color:#b7ed79; } .status[data-status="PENDENTE"],.status[data-status="AGUARDANDO_APROVACAO"] { color:#f0cf8b; } .status[data-status="FALHA"],.status[data-status="CANCELADO"] { color:var(--danger); }
    .empty { padding:30px 22px; text-align:center; color:var(--muted); font-size:13px; line-height:1.6; } .empty strong { color:var(--text); display:block; margin-bottom:6px; }
    .account-note { padding:20px; display:grid; gap:12px; font-size:13px; line-height:1.6; } .account-note strong { color:var(--text); font-weight:550; } .account-note .muted { font-size:12px; }
    .work-panel { margin-bottom:20px; scroll-margin-top:18px; } .is-hidden { display:none; } .work,.affiliate-box { padding:20px; display:grid; gap:18px; } .form-grid { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:16px; }
    .field { display:grid; gap:8px; } .field label { color:var(--muted); font-size:13px; } .input,.select { width:100%; min-height:50px; border:1px solid #3b4859; border-radius:12px; color:var(--text); background:#10161e; padding:12px 14px; } .input::placeholder { color:#93a0b1; } .check { display:flex; align-items:flex-start; gap:10px; font-size:12px; line-height:1.6; color:var(--muted); } .check input { width:18px; height:18px; flex-shrink:0; accent-color:var(--accent); }
    .login { width:min(420px,100%); margin:0 auto; display:grid; gap:14px; text-align:left; }
    .submit,.copy,.secondary { min-height:48px; border-radius:12px; padding:12px 16px; font-size:14px; font-weight:650; } .submit,.copy { background:var(--accent); color:#18240d; border:0; } .secondary { background:var(--panel-2); color:var(--text); border:1px solid var(--line); }
    .result,.api-card { display:grid; gap:12px; padding:18px; background:var(--panel-2); border-radius:14px; border:1px solid var(--line); font-size:13px; overflow-wrap:anywhere; } .api-grid { display:grid; gap:16px; } .api-card ul { padding-left:18px; color:var(--muted); line-height:1.7; } .api-card code { overflow-wrap:anywhere; }
    .link { padding:14px; background:#10161e; border:1px dashed #4b5e3c; border-radius:12px; font-size:12px; overflow-wrap:anywhere; } .qr { width:min(220px,100%); background:white; padding:10px; border-radius:12px; }
    .state { min-height:60vh; display:grid; place-items:center; text-align:center; padding:24px; color:var(--muted); } .state h1 { color:var(--text); margin-bottom:12px; } .state button { margin-top:20px; }
    .skeleton { width:100%; display:grid; gap:16px; text-align:left; } .skeleton-block { height:180px; background:var(--panel); border-radius:24px; animation:breathe 1.4s ease-in-out infinite alternate; } @keyframes breathe { to { opacity:.45; } }
    @media(max-width:760px) { .shell { padding:calc(18px + env(safe-area-inset-top)) 18px calc(28px + env(safe-area-inset-bottom)); } .topbar { margin-bottom:26px; } .dashboard,.grid { grid-template-columns:1fr; gap:16px; } .hero { padding:23px; } .balance { font-size:40px; } .quick { grid-template-columns:repeat(4,minmax(0,1fr)); gap:8px; } .action { display:flex; align-items:center; flex-direction:column; text-align:center; padding:12px 3px; border:0; background:transparent; min-height:82px; } .action-icon { width:46px; height:46px; margin-bottom:9px; border-radius:16px; } .action small { display:none; } .action b { font-size:12px; } .form-grid { grid-template-columns:1fr; } .hero-grid { gap:12px; } .panel-head,.item { padding-left:16px; padding-right:16px; } }
    @media(max-width:360px) { .shell { padding-left:12px; padding-right:12px; } .hero { padding:18px; } .balance { font-size:34px; } .pill { font-size:10px; } .item { gap:8px; grid-template-columns:30px minmax(0,1fr) auto; } .amount { font-size:12px; } }
    @media(prefers-reduced-motion:reduce) { *,*::before,*::after { animation:none!important; transition:none!important; scroll-behavior:auto!important; } }
  </style>
</head>
<body>
  <main class="shell">
    <header class="topbar"><div class="brand"><span class="brand-mark" aria-hidden="true">↗</span>TerrorPay</div><span class="eyebrow">Sua conta digital</span></header>
    <section id="app" class="state" aria-live="polite">Carregando sua conta...</section>
  </main>
  <script>
    const tg = window.Telegram?.WebApp;
    tg?.ready();
    tg?.expand();

    const root = document.getElementById("app");
    const money = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
    const date = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
    const params = new URLSearchParams(location.search);
    const localId = params.get("telegram_id");
    const authQuery = localId ? "?telegram_id=" + encodeURIComponent(localId) : "";
    let currentData = null;
    let homeScreenStatus = "unknown";
    const WEB_TOKEN_KEY = "terrorpay.webSession";
    const inTelegram = Boolean(tg?.initData);

    function getWebToken() {
      try { return window.localStorage?.getItem(WEB_TOKEN_KEY) || null; } catch { return null; }
    }
    function setWebToken(token) {
      try { token ? window.localStorage?.setItem(WEB_TOKEN_KEY, token) : window.localStorage?.removeItem(WEB_TOKEN_KEY); } catch {}
    }
    function usingWebSession() {
      return !inTelegram && Boolean(getWebToken());
    }

    function supportsHomeScreen() {
      return Boolean(tg?.initData && typeof tg.addToHomeScreen === "function"
        && typeof tg.isVersionAtLeast === "function" && tg.isVersionAtLeast("8.0"));
    }

    function updateHomeScreen(status) {
      homeScreenStatus = status;
      const button = document.getElementById("homeScreenButton");
      const hint = document.getElementById("homeScreenHint");
      if (!button || !hint) return;
      button.disabled = status === "added";
      button.textContent = status === "added" ? "Atalho já adicionado ✓" : "Adicionar à tela inicial";
      hint.textContent = status === "added"
        ? "Abra a TerrorPay pelo ícone na tela inicial do celular."
        : status === "unsupported" || !supportsHomeScreen()
          ? "Para criar o atalho, abra pelo Telegram atualizado em um celular compatível."
          : "Acesse sua conta direto pela tela inicial do celular.";
    }

    function checkHomeScreen() {
      updateHomeScreen(homeScreenStatus);
      if (supportsHomeScreen() && typeof tg.checkHomeScreenStatus === "function") {
        try { tg.checkHomeScreenStatus(updateHomeScreen); } catch { updateHomeScreen("unknown"); }
      }
    }

    function addHomeScreen() {
      if (homeScreenStatus === "added") return;
      if (!supportsHomeScreen() || homeScreenStatus === "unsupported") {
        notify("Abra este mini app pelo Telegram atualizado no celular. Se o aparelho for compatível, você poderá adicionar o atalho à tela inicial.");
        return;
      }
      try {
        tg.addToHomeScreen();
        // Only the native success event confirms installation; the user may cancel.
        const hint = document.getElementById("homeScreenHint");
        if (hint) hint.textContent = "Confirme a criação do atalho na janela do Telegram. Se ela não aparecer, confira a tela inicial do celular.";
      } catch {
        notify("Não foi possível abrir a opção de atalho. Tente novamente pelo Telegram atualizado no celular.");
      }
    }

    if (supportsHomeScreen() && typeof tg.onEvent === "function") {
      tg.onEvent("homeScreenAdded", () => updateHomeScreen("added"));
      tg.onEvent("activated", checkHomeScreen);
    }

    function escapeHtml(value) {
      return String(value ?? "").replace(/[&<>"']/g, (char) => ({
        "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;"
      }[char]));
    }

    async function apiFetch(path, options = {}) {
      const response = await fetch(path + authQuery, {
        ...options,
        headers: {
          "Content-Type": "application/json",
          ...(inTelegram ? { Authorization: "tma " + tg.initData } : (getWebToken() ? { Authorization: "web " + getWebToken() } : {})),
          ...(options.headers || {})
        }
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        const error = new Error(data.message || "Nao foi possivel concluir a operacao.");
        if (data.code === "auth_required" && !inTelegram && !localId) {
          setWebToken(null);
          error.authRequired = true;
        }
        throw error;
      }
      return data;
    }

    function notify(message) {
      if (tg?.showPopup) {
        tg.showPopup({ title: "TerrorPay", message, buttons: [{ type: "ok" }] });
      } else {
        alert(message);
      }
    }

    function setWorkPanel(html) {
      const panel = document.getElementById("workPanel");
      if (panel) {
        panel.classList.remove("is-hidden");
        panel.innerHTML = html;
        const heading = panel.querySelector(".panel-head");
        if (heading) {
          const close = document.createElement("button");
          close.type = "button";
          close.className = "text-button";
          close.textContent = "Fechar ×";
          close.setAttribute("aria-label", "Fechar painel e voltar à conta");
          close.addEventListener("click", () => {
            panel.classList.add("is-hidden");
            document.querySelector(".action")?.focus();
          });
          heading.appendChild(close);
        }
      }
      panel?.focus({ preventScroll: true });
      panel?.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" });
      panel?.querySelectorAll(".field").forEach((field, index) => {
        const input = field.querySelector("input,select");
        const label = field.querySelector("label");
        if (input && label) { input.id ||= "field-" + index; label.htmlFor = input.id; }
      });
    }

    function itemHtml(item, kind) {
      const isDeposit = kind === "deposit";
      const amount = Number(item.amount ?? 0);
      return '<div class="item">' +
        '<span class="item-icon ' + (isDeposit ? '' : 'out') + '" aria-hidden="true">' + (isDeposit ? '↓' : '↗') + '</span><div><div class="item-title">' + escapeHtml(isDeposit ? "Depósito PIX" : "Saque PIX") + '</div>' +
        '<div class="status" data-status="' + escapeHtml(item.status) + '">' + escapeHtml(item.statusLabel) + ' · ' + date.format(new Date(item.createdAt)) + '</div></div>' +
        '<div class="amount ' + (isDeposit ? "positive" : "negative") + '">' + (isDeposit ? "+" : "-") + money.format(amount) + '</div>' +
      '</div>';
    }

    function initials(value) {
      const cleaned = String(value || "TP").trim();
      return cleaned
        .split(/\\s+/)
        .filter(Boolean)
        .slice(0, 2)
        .map((part) => part.charAt(0).toUpperCase())
        .join("") || "TP";
    }

    function render(data) {
      currentData = data;
      const profileName = data.user.displayName || data.user.username || "Cliente TerrorPay";
      const profileHandle = data.user.username ? "@" + data.user.username : "ID " + data.user.telegramId;
      const avatar = data.user.photoUrl
        ? '<div class="avatar"><img src="' + escapeHtml(data.user.photoUrl) + '" alt=""></div>'
        : '<div class="avatar">' + escapeHtml(initials(profileName)) + '</div>';

      root.className = "";
      const recent = [...data.deposits.map((item) => ({ ...item, kind: "deposit" })), ...data.withdraws.map((item) => ({ ...item, kind: "withdraw" }))]
        .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)).slice(0, 5);
      root.innerHTML =
        '<div class="profile-card">' + avatar + '<div class="profile-main"><strong>Olá, ' + escapeHtml(profileName) + '</strong><span>Bom ter você por aqui.</span></div></div>' +
        '<section class="dashboard" aria-label="Sua conta">' +
          '<div class="hero"><div class="hero-top"><p class="balance-label">Saldo disponível</p><div class="hero-note"><span class="pill"><span class="status-dot"></span>Minha conta</span></div></div>' +
          '<div class="balance">' + money.format(data.balance) + '</div>' +
          '<div class="hero-grid"><div class="metric"><span>Entradas recentes</span><strong>' + money.format(data.totals.deposits) + '</strong></div><div class="metric"><span>Saídas recentes</span><strong>' + money.format(data.totals.withdraws) + '</strong></div></div></div>' +
          '<nav class="quick" aria-label="Ações da conta">' +
            '<button class="action" data-action="deposit"><span class="action-icon" aria-hidden="true">↓</span><span><b>Depositar</b><small>Receba por PIX</small></span></button>' +
            '<button class="action" data-action="withdraw"><span class="action-icon" aria-hidden="true">↗</span><span><b>Sacar</b><small>Envie para sua chave</small></span></button>' +
            '<button class="action" data-action="extract"><span class="action-icon" aria-hidden="true">≡</span><span><b>Extrato</b><small>Seus movimentos</small></span></button>' +
            '<button class="action" data-action="affiliates"><span class="action-icon" aria-hidden="true">♧</span><span><b>Afiliados</b><small>Suas indicações</small></span></button>' +
          '</nav>' +
        '</section>' +
        '<section class="panel work-panel is-hidden" id="workPanel" tabindex="-1"></section>' +
        '<div class="grid"><section class="panel"><div class="panel-head"><h2>Últimas movimentações</h2><button class="text-button" data-action="extract">Ver extrato ↗</button></div><div class="list">' +
          (recent.length ? recent.map((item) => itemHtml(item, item.kind)).join("") : '<div class="empty"><strong>Seu primeiro PIX começa aqui</strong>Deposite para começar a movimentar sua conta.<br><button class="text-button" data-action="deposit">Fazer um depósito ↗</button></div>') +
        '</div></section><aside class="panel"><div class="panel-head"><h2>Detalhes da conta</h2></div><div class="account-note"><span class="eyebrow">Taxa por transação</span><strong>' + escapeHtml(data.summary.feeDisplay) + '</strong><p class="muted">Confira o valor da operação antes de continuar.</p><span class="muted">ID Telegram · ' + escapeHtml(data.user.telegramId) + '</span><button class="secondary" id="homeScreenButton" data-action="home-screen">Adicionar à tela inicial</button><p class="muted" id="homeScreenHint" role="status">Acesse sua conta direto pela tela inicial do celular.</p><button class="secondary" data-action="api">Integração API ↗</button>' + (usingWebSession() ? '<button class="secondary" data-action="logout">Sair da conta</button>' : '') + '</div></aside></div>';

      document.querySelectorAll("[data-action]").forEach((button) => {
        button.addEventListener("click", () => openAction(button.dataset.action));
      });
      checkHomeScreen();
    }

    function openAction(action) {
      if (action === "home-screen") return addHomeScreen();
      if (action === "deposit") return openDeposit();
      if (action === "withdraw") return openWithdraw();
      if (action === "extract") return openExtract();
      if (action === "affiliates") return openAffiliates();
      if (action === "api") return openApiDocs();
      if (action === "logout") return logout();
    }

    function logout() {
      setWebToken(null);
      currentData = null;
      showLogin("Você saiu da conta.");
    }

    function showLogin(message) {
      root.className = "state";
      root.innerHTML =
        '<div class="login"><h1>Entrar na sua conta</h1>' +
        '<p class="subtitle">Acesse pelo navegador usando seu ID do Telegram e a senha web.</p>' +
        '<form class="work" id="loginForm" autocomplete="on">' +
          '<div class="field"><label for="loginId">ID do usuário</label><input class="input" id="loginId" name="telegramId" inputmode="numeric" pattern="[0-9]*" autocomplete="username" placeholder="Ex.: 7362058155" required></div>' +
          '<div class="field"><label for="loginPassword">Senha web</label><input class="input" id="loginPassword" name="password" type="password" autocomplete="current-password" required></div>' +
          '<button class="submit" type="submit">Entrar</button>' +
          '<p class="subtitle" id="loginMessage" role="status">' + escapeHtml(message || "") + '</p>' +
        '</form>' +
        '<p class="subtitle">Ainda não tem senha? No bot do Telegram envie <b>/senhaweb SUA_SENHA</b>. Sem acesso ao Telegram, peça ao suporte para definir uma.</p></div>';
      const form = document.getElementById("loginForm");
      form.addEventListener("submit", async (event) => {
        event.preventDefault();
        const status = document.getElementById("loginMessage");
        const button = form.querySelector("button[type=submit]");
        if (button) button.disabled = true;
        if (status) status.textContent = "Entrando…";
        try {
          const response = await fetch("/app/api/login", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              telegramId: String(form.elements.telegramId.value || "").trim(),
              password: String(form.elements.password.value || "")
            })
          });
          const data = await response.json().catch(() => ({}));
          if (!response.ok || !data.token) throw new Error(data.message || "Não foi possível entrar.");
          setWebToken(data.token);
          await boot();
        } catch (error) {
          if (status) status.textContent = error.message;
          if (button) button.disabled = false;
        }
      });
    }

    function openDeposit() {
      setWorkPanel(
        '<div class="panel-head"><h2>Novo depósito</h2><span class="muted">PIX</span></div>' +
        '<form class="work" id="depositForm">' +
          '<div class="field"><label>Valor em reais</label><input class="input" name="amount" inputmode="decimal" placeholder="Ex.: 10.50" required></div>' +
          '<button class="submit" type="submit">Gerar PIX</button>' +
          '<div id="operationResult"></div>' +
        '</form>'
      );
      document.getElementById("depositForm").addEventListener("submit", async (event) => {
        event.preventDefault();
        const submitButton = event.currentTarget.querySelector('[type="submit"]');
        if (submitButton.disabled) return;
        submitButton.disabled = true;
        const resultBox = document.getElementById("operationResult");
        const amount = Number(new FormData(event.currentTarget).get("amount").toString().replace(",", "."));
        resultBox.innerHTML = '<div class="result"><span class="muted">Gerando PIX...</span></div>';
        try {
          const deposit = await apiFetch("/app/api/deposits", {
            method: "POST",
            body: JSON.stringify({ amount })
          });
          const qr = deposit.qrCodeBase64
            ? '<img class="qr" src="' + escapeHtml(deposit.qrCodeBase64) + '" alt="QR Code PIX">'
            : deposit.qrCodeUrl ? '<img class="qr" src="' + escapeHtml(deposit.qrCodeUrl) + '" alt="QR Code PIX">' : "";
          resultBox.innerHTML =
            '<div class="result">' +
              '<strong>PIX gerado: ' + money.format(deposit.amount) + '</strong>' +
              qr +
              '<div class="link" id="pixCode">' + escapeHtml(deposit.copyPaste || "Codigo nao informado pela integracao.") + '</div>' +
              '<button class="secondary" type="button" id="copyPix">Copiar codigo PIX</button>' +
            '</div>';
          document.getElementById("copyPix").addEventListener("click", async () => {
            await navigator.clipboard?.writeText(deposit.copyPaste || "").catch(() => {});
            notify("Codigo PIX copiado.");
          });
        } catch (error) {
          resultBox.innerHTML = '<div class="result"><strong>Falha ao gerar PIX</strong><span class="muted">' + escapeHtml(error.message) + '</span></div>';
        } finally {
          submitButton.disabled = false;
        }
      });
    }

    function openWithdraw() {
      const termsField = currentData.user.termsAcceptedAt
        ? ""
        : '<div class="field"><label>Termos de uso</label><label class="check"><input type="checkbox" name="acceptTerms" required> <span>Confirmo que minhas transações são lícitas e autorizadas. Em caso de uso malicioso ou violação dos termos, o saldo poderá ficar bloqueado e não será estornado.</span></label></div>';
      const savedOptions = currentData.savedPixKeys.length
        ? '<div class="field"><label>Chaves salvas</label><select class="select" id="savedPixKey"><option value="">Informar nova chave</option>' +
          currentData.savedPixKeys.map((item) => '<option value="' + escapeHtml(item.id) + '">' + escapeHtml((item.alias || item.pixKeyType) + " - " + item.maskedPixKey) + '</option>').join("") +
          '</select></div>'
        : "";
      setWorkPanel(
        '<div class="panel-head"><h2>Novo saque</h2><span class="muted">PIX</span></div>' +
        '<form class="work" id="withdrawForm">' +
          '<div class="form-grid">' +
            '<div class="field"><label>Valor em reais</label><input class="input" name="amount" inputmode="decimal" placeholder="Ex.: 10.50" required></div>' +
            '<div class="field"><label>Modo da taxa</label><select class="select" name="feeMode"><option value="add_fee">Valor + taxa</option><option value="discount_fee">Descontar taxa</option></select></div>' +
          '</div>' +
          savedOptions +
          '<div class="field"><label>Chave PIX</label><input class="input" name="pixKey" placeholder="CPF, e-mail, telefone ou chave aleatoria" required></div>' +
          '<label class="check"><input type="checkbox" name="savePixKey"> <span>Salvar esta chave PIX para próximos saques</span></label>' +
          '<div class="field" id="pixAliasField" style="display:none"><label>Apelido da chave</label><input class="input" name="pixKeyAlias" placeholder="Ex.: Minha conta principal"></div>' +
          termsField +
          '<button class="submit" type="submit">Solicitar saque</button>' +
          '<div id="operationResult"></div>' +
        '</form>'
      );
      const savedSelect = document.getElementById("savedPixKey");
      const pixInput = document.querySelector("#withdrawForm input[name='pixKey']");
      savedSelect?.addEventListener("change", () => {
        const item = currentData.savedPixKeys.find((key) => String(key.id) === savedSelect.value);
        pixInput.value = item ? item.pixKey : "";
        pixInput.required = !item;
      });
      document.querySelector("#withdrawForm input[name='savePixKey']").addEventListener("change", (event) => {
        document.getElementById("pixAliasField").style.display = event.currentTarget.checked ? "grid" : "none";
      });
      document.getElementById("withdrawForm").addEventListener("submit", async (event) => {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        const submitButton = event.currentTarget.querySelector('[type="submit"]');
        if (submitButton.disabled) return;
        submitButton.disabled = true;
        const resultBox = document.getElementById("operationResult");
        resultBox.innerHTML = '<div class="result"><span class="muted">Enviando solicitação...</span></div>';
        try {
          const withdraw = await apiFetch("/app/api/withdraws", {
            method: "POST",
            body: JSON.stringify({
              amount: Number(form.get("amount").toString().replace(",", ".")),
              pixKey: form.get("pixKey").toString(),
              feeMode: form.get("feeMode").toString(),
              acceptTerms: form.get("acceptTerms") === "on",
              savePixKey: form.get("savePixKey") === "on",
              pixKeyAlias: form.get("pixKeyAlias")?.toString() || ""
            })
          });
          resultBox.innerHTML =
            '<div class="result">' +
              '<strong>Saque solicitado</strong>' +
              '<span class="muted">Status: ' + escapeHtml(withdraw.statusLabel) + '</span>' +
              '<span>Valor enviado: ' + money.format(withdraw.amount) + '</span>' +
              '<span>Taxa: ' + money.format(withdraw.feeAmount) + '</span>' +
              '<span>Débito total: ' + money.format(withdraw.totalDebit) + '</span>' +
              (withdraw.savedPixKey ? '<span>Chave PIX salva para próximos saques.</span>' : '') +
            '</div>';
          currentData = await apiFetch("/app/api/me").catch(() => currentData);
          document.querySelector(".balance").textContent = money.format(currentData.balance);
        } catch (error) {
          resultBox.innerHTML = '<div class="result"><strong>Falha no saque</strong><span class="muted">' + escapeHtml(error.message) + '</span></div>';
        } finally {
          submitButton.disabled = false;
        }
      });
    }

    function openExtract() {
      const movements = [...currentData.deposits.map((item) => ({ ...item, kind: "deposit" })), ...currentData.withdraws.map((item) => ({ ...item, kind: "withdraw" }))]
        .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
      setWorkPanel(
        '<div class="panel-head"><h2>Extrato</h2><span class="muted">Movimentações recentes</span></div>' +
        '<div class="list">' + (movements.length ? movements.map((item) => itemHtml(item, item.kind)).join("") : '<div class="empty"><strong>Nenhuma movimentação ainda</strong>Seus depósitos e saques aparecerão aqui.</div>') + '</div>'
      );
    }

    function openAffiliates() {
      const link = currentData.affiliate.link || ("Use /start ref_" + currentData.user.telegramId);
      const recent = currentData.affiliate.lastCommissions.length
        ? currentData.affiliate.lastCommissions.map((item) => '<div class="item"><div><div class="item-title">' + money.format(item.amount) + '</div><div class="item-sub">' + escapeHtml(item.percent) + '% sobre taxa · ' + date.format(new Date(item.createdAt)) + '</div></div></div>').join("")
        : '<div class="item"><div><div class="item-title">Nenhuma comissão ainda</div><div class="item-sub">Compartilhe seu link para começar.</div></div></div>';
      setWorkPanel(
        '<div class="panel-head"><h2>Afiliados</h2><span class="muted">' + escapeHtml(currentData.affiliate.percent) + '%</span></div>' +
        '<div class="affiliate-box">' +
          '<div class="form-grid">' +
            '<div class="metric"><span class="muted">Indicados</span><strong>' + escapeHtml(currentData.affiliate.referralsCount) + '</strong></div>' +
            '<div class="metric"><span class="muted">Comissão total</span><strong>' + money.format(currentData.affiliate.totalCommission) + '</strong></div>' +
          '</div>' +
          '<div class="link">' + escapeHtml(link) + '</div>' +
          '<div class="list">' + recent + '</div>' +
        '</div>'
      );
    }

    function openApiDocs() {
      const createUrl = location.origin + "/create_payment?user_id=" + encodeURIComponent(currentData.user.telegramId) + "&valor=10.50";
      const verifyUrl = location.origin + "/verify_payment?payment_id=terrorpay-deposit-EXEMPLO";
      setWorkPanel(
        '<div class="panel-head"><h2>API</h2><span class="muted">Integração</span></div>' +
        '<div class="work api-grid">' +
          '<div class="api-card">' +
            '<strong>Gerar pagamento PIX</strong>' +
            '<code>GET /create_payment</code>' +
            '<ul><li>user_id: ID do usuário no Telegram</li><li>valor: valor do pagamento em reais</li></ul>' +
            '<div class="link" id="createPaymentUrl">' + escapeHtml(createUrl) + '</div>' +
            '<button class="secondary" type="button" id="copyCreatePayment">Copiar exemplo</button>' +
          '</div>' +
          '<div class="api-card">' +
            '<strong>Verificar pagamento</strong>' +
            '<code>GET /verify_payment</code>' +
            '<ul><li>payment_id: txid retornado na criação do PIX</li></ul>' +
            '<div class="link" id="verifyPaymentUrl">' + escapeHtml(verifyUrl) + '</div>' +
            '<button class="secondary" type="button" id="copyVerifyPayment">Copiar exemplo</button>' +
          '</div>' +
          '<div class="api-card">' +
            '<strong>Retorno esperado</strong>' +
            '<code>{ "txid": "...", "pixCopiaECola": "...", "qrcode_base64": "...", "status": "ATIVA" }</code>' +
            '<span class="muted">Taxa aplicada: ' + escapeHtml(currentData.summary.feeDisplay) + ' por transação.</span>' +
          '</div>' +
        '</div>'
      );
      document.getElementById("copyCreatePayment").addEventListener("click", async () => {
        await navigator.clipboard?.writeText(createUrl).catch(() => {});
        notify("Exemplo de criação copiado.");
      });
      document.getElementById("copyVerifyPayment").addEventListener("click", async () => {
        await navigator.clipboard?.writeText(verifyUrl).catch(() => {});
        notify("Exemplo de verificação copiado.");
      });
    }

    async function boot(showLoading = true) {
      if (!inTelegram && !localId && !getWebToken()) {
        showLogin();
        return;
      }
      try {
        if (showLoading) {
          root.className = "state";
          root.innerHTML = '<div class="skeleton"><p>Carregando sua conta…</p><div class="skeleton-block"></div><div class="skeleton-block"></div></div>';
        }
        render(await apiFetch("/app/api/me"));
      } catch (error) {
        if (error.authRequired) {
          showLogin("Sua sessão expirou. Entre novamente.");
          return;
        }
        root.className = "state";
        root.innerHTML = "<div><h1>Não foi possível abrir sua conta</h1><p class='subtitle'>" + escapeHtml(error.message) + "</p><button class='secondary' id='retry'>Tentar novamente</button><p class='subtitle'>Se o acesso expirou, reabra pelo bot no Telegram ou entre novamente com seu ID.</p></div>";
        document.getElementById("retry").addEventListener("click", () => boot());
      }
    }

    boot();
  </script>
</body>
</html>`;
}
function registerMiniAppRoutes(app) {
    app.get("/", (_req, res) => {
        res.redirect(302, "/app");
    });
    app.get("/app", (_req, res) => {
        res.type("html").send(miniAppHtml());
    });
    app.post("/app/api/login", (req, res) => {
        const rawId = String(req.body?.telegramId ?? "").trim();
        const password = String(req.body?.password ?? "");
        const ipKey = `ip:${req.ip ?? "unknown"}`;
        const idKey = `id:${rawId}`;
        if ((0, webAuth_1.isLoginLocked)(ipKey) || (0, webAuth_1.isLoginLocked)(idKey)) {
            res.status(429).json({ ok: false, message: "Muitas tentativas. Aguarde 15 minutos e tente de novo." });
            return;
        }
        const telegramId = /^\d{1,20}$/.test(rawId) ? Number(rawId) : NaN;
        const user = Number.isSafeInteger(telegramId) ? repositories_1.repositories.getUserByTelegramId(telegramId) : null;
        const passwordHash = user ? repositories_1.repositories.getWebPasswordHash(user.id) : null;
        if (!user || !passwordHash || !(0, webAuth_1.verifyWebPassword)(password, passwordHash)) {
            (0, webAuth_1.registerLoginFailure)(ipKey);
            (0, webAuth_1.registerLoginFailure)(idKey);
            res.status(401).json({
                ok: false,
                message: "ID ou senha incorretos. A senha é criada no bot com /senhaweb ou pelo suporte.",
            });
            return;
        }
        if (user.isBlocked) {
            res.status(403).json({ ok: false, message: "Conta bloqueada. Fale com o suporte." });
            return;
        }
        (0, webAuth_1.clearLoginFailures)(ipKey);
        (0, webAuth_1.clearLoginFailures)(idKey);
        res.json({ ok: true, token: (0, webAuth_1.createWebSessionToken)(user.telegramId, passwordHash) });
    });
    app.get("/app/api/me", (req, res) => {
        const resolved = resolveMiniAppUserRecord(req);
        if (!resolved) {
            res.status(401).json({ ok: false, code: "auth_required", message: "Entre com seu ID e senha ou abra pelo Telegram." });
            return;
        }
        const { user } = resolved;
        const summary = terrorPayService_1.terrorPayService.getSummary(user.id);
        const deposits = repositories_1.repositories.listDeposits(user.id, 5).map((item) => ({
            ...item,
            statusLabel: depositStatusLabel(item.status),
        }));
        const withdraws = repositories_1.repositories.listWithdraws(user.id, 5).map((item) => ({
            ...item,
            statusLabel: withdrawStatusLabel(item.status),
        }));
        const affiliate = repositories_1.repositories.getAffiliateSummary(user.id);
        const savedPixKeys = repositories_1.repositories.listSavedPixKeys(user.id).slice(0, 10).map((item) => ({
            ...item,
            maskedPixKey: maskPixKeyForApp(item.pixKey),
        }));
        res.json({
            ok: true,
            verified: resolved.verified,
            user: {
                id: user.id,
                telegramId: user.telegramId,
                username: user.username,
                displayName: resolved.displayName,
                photoUrl: resolved.photoUrl,
                termsAcceptedAt: user.termsAcceptedAt,
            },
            balance: summary.balance,
            summary: {
                feeDisplay: summary.feeDisplay,
                feeMode: summary.feeMode,
            },
            totals: {
                deposits: deposits
                    .filter((item) => item.status === "COMPLETO")
                    .reduce((total, item) => total + Number(item.amount), 0),
                withdraws: withdraws
                    .filter((item) => item.status === "COMPLETO")
                    .reduce((total, item) => total + Number(item.amount), 0),
            },
            deposits,
            withdraws,
            savedPixKeys,
            affiliate: {
                ...affiliate,
                percent: repositories_1.repositories.getAffiliateCommissionPercent(),
                enabled: repositories_1.repositories.getAffiliatesEnabled() && !user.affiliateBlocked,
                link: buildAffiliateLink(user.telegramId),
            },
        });
    });
    app.post("/app/api/deposits", async (req, res) => {
        const resolved = resolveMiniAppUserRecord(req);
        if (!resolved) {
            res.status(401).json({ ok: false, code: "auth_required", message: "Entre com seu ID e senha ou abra pelo Telegram." });
            return;
        }
        const amount = Number(req.body?.amount);
        if (!Number.isFinite(amount) || amount < 3) {
            res.status(400).json({ ok: false, message: "O valor minimo para deposito e R$ 3,00." });
            return;
        }
        try {
            const deposit = await terrorPayService_1.terrorPayService.createDeposit(resolved.user, amount);
            res.json({
                ok: true,
                externalId: deposit.externalId,
                amount: deposit.amount,
                feeAmount: deposit.feeAmount,
                netAmount: deposit.netAmount,
                copyPaste: deposit.copyPaste,
                qrCodeUrl: deposit.qrCodeUrl,
                qrCodeBase64: deposit.qrCodeBase64,
            });
        }
        catch (error) {
            res.status(500).json({
                ok: false,
                message: error instanceof Error ? error.message : "Falha ao gerar PIX.",
            });
        }
    });
    app.post("/app/api/withdraws", async (req, res) => {
        const resolved = resolveMiniAppUserRecord(req);
        if (!resolved) {
            res.status(401).json({ ok: false, code: "auth_required", message: "Entre com seu ID e senha ou abra pelo Telegram." });
            return;
        }
        const amount = Number(req.body?.amount);
        const pixKey = String(req.body?.pixKey ?? "").trim();
        const feeMode = req.body?.feeMode === "discount_fee" ? "discount_fee" : "add_fee";
        const savePixKey = req.body?.savePixKey === true;
        const pixKeyAlias = String(req.body?.pixKeyAlias ?? "").trim();
        if (!Number.isFinite(amount) || amount <= 0) {
            res.status(400).json({ ok: false, message: "Informe um valor valido para saque." });
            return;
        }
        if (!pixKey) {
            res.status(400).json({ ok: false, message: "Informe uma chave PIX." });
            return;
        }
        if (resolved.user.balanceBlocked) {
            res.status(403).json({ ok: false, message: "Seu saldo esta bloqueado para saques." });
            return;
        }
        if (!resolved.user.termsAcceptedAt && req.body?.acceptTerms !== true) {
            res.status(403).json({ ok: false, message: "Aceite os termos de uso para continuar." });
            return;
        }
        try {
            if (!resolved.user.termsAcceptedAt) {
                repositories_1.repositories.acceptTerms(resolved.user.id);
            }
            const user = repositories_1.repositories.getUserById(resolved.user.id) ?? resolved.user;
            const pixKeyType = detectPixKeyType(pixKey);
            const withdraw = await terrorPayService_1.terrorPayService.requestWithdraw(user, amount, pixKey, pixKeyType, feeMode);
            let savedPixKey = false;
            if (savePixKey && !repositories_1.repositories.hasSavedPixKey(user.id, pixKey, pixKeyType)) {
                repositories_1.repositories.savePixKey(user.id, pixKey, pixKeyType, pixKeyAlias || undefined);
                savedPixKey = true;
            }
            res.json({
                ok: true,
                ...withdraw,
                pixKeyType,
                savedPixKey,
                statusLabel: withdrawStatusLabel(withdraw.status),
            });
        }
        catch (error) {
            res.status(500).json({
                ok: false,
                message: error instanceof Error ? error.message : "Falha ao solicitar saque.",
            });
        }
    });
}
