const defaults = require("../../config/aiCreditPricing.json");

const FX_URL = "https://api.frankfurter.dev/v2/rate/usd/ngn";
let refreshPromise;

const calculateCredits = (usage, settings) => {
  const input = Math.max(0, Number(usage.inputTokens) || 0) + Math.max(0, Number(usage.toolUseTokens) || 0);
  const output = Math.max(0, Number(usage.outputTokens) || 0) + Math.max(0, Number(usage.thinkingTokens) || 0);
  return Math.ceil((input + output * settings.outputTokenWeight) / settings.weightedTokensPerCredit);
};

const estimateProviderCostKobo = (usage, settings) => {
  const inputTokens = BigInt(Math.max(0, Number(usage.inputTokens) || 0) + Math.max(0, Number(usage.toolUseTokens) || 0));
  const outputTokens = BigInt(Math.max(0, Number(usage.outputTokens) || 0) + Math.max(0, Number(usage.thinkingTokens) || 0));
  const tokenRate = inputTokens * BigInt(settings.inputUsdMicrosPerMillion)
    + outputTokens * BigInt(settings.outputUsdMicrosPerMillion);
  const numerator = tokenRate * BigInt(settings.fxNgnPerUsdMilli) * 100n;
  const denominator = 1000000000000000n;
  return Number((numerator + denominator - 1n) / denominator);
};

const calculateRecommendedPriceKobo = (settings) => {
  const creditCostKobo = settings.weightedTokensPerCredit
    * settings.inputUsdMicrosPerMillion
    * settings.fxNgnPerUsdMilli
    * 100
    / 1000000000000000;
  const netRevenueFactor = 1 - settings.targetMarginPercent / 100 - settings.paystackFeeBasisPoints / 10000;
  if (netRevenueFactor <= 0) return null;
  const basePriceKobo = creditCostKobo / netRevenueFactor;
  const flatFeeApplies = settings.minimumCredits * basePriceKobo >= 250000
    || settings.minimumCredits * (Math.ceil(basePriceKobo / 5) * 5) >= 250000;
  const flatFeeKobo = flatFeeApplies ? 10000 : 0;
  const rawKobo = (creditCostKobo * settings.minimumCredits + flatFeeKobo)
    / (netRevenueFactor * settings.minimumCredits);
  return Math.ceil(rawKobo / 5) * 5;
};

const applyFx = async (settings, client) => {
  if (refreshPromise) return refreshPromise;
  const isFresh = settings.fxRateUpdatedAt
    && Date.now() - new Date(settings.fxRateUpdatedAt).getTime() < 24 * 60 * 60 * 1000;
  if (isFresh) return settings;

  refreshPromise = (async () => {
    try {
      const response = await fetch(FX_URL, { signal: AbortSignal.timeout(5000) });
      if (!response.ok) throw new Error(`FX provider returned ${response.status}`);
      const data = await response.json();
      if (data.base !== "USD" || data.quote !== "NGN" || !Number.isFinite(data.rate) || data.rate <= 0) {
        throw new Error("FX provider returned an invalid USD/NGN quote.");
      }
      const buffered = Math.max(
        settings.fxFloorNgnPerUsdMilli,
        Math.ceil(data.rate * 1000 * (1 + settings.fxBufferPercent / 100)),
      );
      return client.aiCreditSettings.update({
        where: { id: settings.id },
        data: { fxNgnPerUsdMilli: buffered, fxRateUpdatedAt: new Date(), fxRateSource: `Frankfurter ${data.date}` },
      });
    } catch (error) {
      console.warn("USD/NGN reference rate refresh failed; using the last saved rate:", error.message);
      return settings;
    } finally {
      refreshPromise = null;
    }
  })();
  return refreshPromise;
};

const getPricingSnapshot = async (client, settings) => {
  const refreshed = await applyFx(settings, client);
  return {
    currentPricePerCreditKobo: refreshed.pricePerCreditKobo,
    recommendedPricePerCreditKobo: calculateRecommendedPriceKobo(refreshed),
    weightedTokensPerCredit: refreshed.weightedTokensPerCredit,
    outputTokenWeight: refreshed.outputTokenWeight,
    targetMarginPercent: refreshed.targetMarginPercent,
    inputUsdPerMillion: refreshed.inputUsdMicrosPerMillion / 1000000,
    outputUsdPerMillion: refreshed.outputUsdMicrosPerMillion / 1000000,
    fxNgnPerUsd: refreshed.fxNgnPerUsdMilli / 1000,
    fxRateUpdatedAt: refreshed.fxRateUpdatedAt,
    fxRateSource: refreshed.fxRateSource || "Planning floor; reference rate not yet available",
    minimumCredits: refreshed.minimumCredits,
    maximumCredits: refreshed.maximumCredits,
  };
};

const pricingDefaults = {
  weightedTokensPerCredit: defaults.weightedTokensPerCredit,
  outputTokenWeight: defaults.outputTokenWeight,
  inputUsdMicrosPerMillion: defaults.inputUsdMicrosPerMillion,
  outputUsdMicrosPerMillion: defaults.outputUsdMicrosPerMillion,
  targetMarginPercent: defaults.targetMarginPercent,
  paystackFeeBasisPoints: defaults.paystackFeeBasisPoints,
  fxFloorNgnPerUsdMilli: defaults.fxFloorNgnPerUsdMilli,
  fxBufferPercent: defaults.fxBufferPercent,
};

module.exports = { calculateCredits, estimateProviderCostKobo, calculateRecommendedPriceKobo, getPricingSnapshot, pricingDefaults };
