"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.MINIMUM_SERVICE_FEE = exports.PROVIDER_TRANSACTION_COST = void 0;
exports.calculateTransactionFee = calculateTransactionFee;
exports.describeFee = describeFee;
exports.PROVIDER_TRANSACTION_COST = 0.50;
exports.MINIMUM_SERVICE_FEE = 0.70;
function calculateTransactionFee(amount, mode, value) {
    if (!Number.isFinite(amount) || amount <= 0 || !Number.isFinite(value) || value < 0) {
        throw new Error("Valor ou taxa inválidos.");
    }
    const marginCents = Math.max(70, Math.round((mode === "fixed" ? value : amount * value / 100) * 100));
    return (50 + marginCents) / 100;
}
function describeFee(mode, value) {
    return mode === "fixed"
        ? `R$ ${calculateTransactionFee(1, mode, value).toFixed(2)} (gate R$ 0,50 + serviço)`
        : `R$ 0,50 + ${value}% (serviço mínimo R$ 0,70)`;
}
