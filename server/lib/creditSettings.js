const prisma = require("./prisma");
const defaults = require("../../config/aiCreditPricing.json");

const ensureCreditRecords = async (client = prisma) => {
  const [settings, inventory] = await Promise.all([
    client.aiCreditSettings.upsert({
      where: { id: "global" },
      create: {
        id: "global",
        pricePerCreditKobo: Math.round(defaults.legacyPriceNaira * 100),
        minimumCredits: defaults.minimumCredits,
        maximumCredits: defaults.maximumCredits,
        weightedTokensPerCredit: defaults.weightedTokensPerCredit,
        outputTokenWeight: defaults.outputTokenWeight,
        inputUsdMicrosPerMillion: defaults.inputUsdMicrosPerMillion,
        outputUsdMicrosPerMillion: defaults.outputUsdMicrosPerMillion,
        targetMarginPercent: defaults.targetMarginPercent,
        paystackFeeBasisPoints: defaults.paystackFeeBasisPoints,
        fxFloorNgnPerUsdMilli: defaults.fxFloorNgnPerUsdMilli,
        fxBufferPercent: defaults.fxBufferPercent,
        fxNgnPerUsdMilli: defaults.fxFloorNgnPerUsdMilli,
        billingVersion: 1,
      },
      update: {},
    }),
    client.aiCreditInventory.upsert({
      where: { id: "global" },
      create: { id: "global" },
      update: {},
    }),
  ]);
  return { settings, inventory };
};

module.exports = { ensureCreditRecords };
