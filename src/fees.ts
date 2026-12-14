export const PROVIDER_TRANSACTION_COST = 0.50;
export const MINIMUM_SERVICE_FEE = 0.70;

export function calculateTransactionFee(amount: number, mode: "fixed" | "percent", value: number): number {
  if (!Number.isFinite(amount) || amount <= 0 || !Number.isFinite(value) || value < 0) {
    throw new Error("Valor ou taxa inválidos.");
  }
  const marginCents = Math.max(70, Math.round((mode === "fixed" ? value : amount * value / 100) * 100));
  return (50 + marginCents) / 100;
}

export function describeFee(mode: "fixed" | "percent", value: number): string {
  return mode === "fixed"
    ? `R$ ${calculateTransactionFee(1, mode, value).toFixed(2)} (gate R$ 0,50 + serviço)`
    : `R$ 0,50 + ${value}% (serviço mínimo R$ 0,70)`;
}
