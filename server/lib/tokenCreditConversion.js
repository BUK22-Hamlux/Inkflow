const prisma = require("./prisma");
const defaults = require("../../config/aiCreditPricing.json");

const CONVERSION_REFERENCE = "migration:token-credit-v1";
const CONVERSION_KIND = "token_balance_conversion_v1";
const NEW_PRICE_PER_CREDIT_KOBO = Math.round(defaults.priceNaira * 100);
const LEGACY_DEFAULT_PRICE_PER_CREDIT_KOBO = 20;

const getCurrentSettings = (settings) => ({
  pricePerCreditKobo: NEW_PRICE_PER_CREDIT_KOBO,
  minimumCredits: settings?.minimumCredits || defaults.minimumCredits,
  maximumCredits: settings?.maximumCredits || defaults.maximumCredits,
  weightedTokensPerCredit: defaults.weightedTokensPerCredit,
  outputTokenWeight: defaults.outputTokenWeight,
  inputUsdMicrosPerMillion: defaults.inputUsdMicrosPerMillion,
  outputUsdMicrosPerMillion: defaults.outputUsdMicrosPerMillion,
  targetMarginPercent: defaults.targetMarginPercent,
  paystackFeeBasisPoints: defaults.paystackFeeBasisPoints,
  fxFloorNgnPerUsdMilli: defaults.fxFloorNgnPerUsdMilli,
  fxBufferPercent: defaults.fxBufferPercent,
  fxNgnPerUsdMilli: settings?.fxNgnPerUsdMilli || defaults.fxFloorNgnPerUsdMilli,
  billingVersion: 2,
});

const convertAmount = (amount, oldPricePerCreditKobo) => Number(
  (BigInt(amount) * BigInt(oldPricePerCreditKobo)) / BigInt(NEW_PRICE_PER_CREDIT_KOBO),
);

const convertLegacyAiCredits = async () => prisma.$transaction(async (tx) => {
  await tx.aiCreditSettings.upsert({
    where: { id: "global" },
    create: { id: "global", pricePerCreditKobo: LEGACY_DEFAULT_PRICE_PER_CREDIT_KOBO },
    update: {},
  });
  await tx.$queryRaw`SELECT id FROM "AiCreditSettings" WHERE id = 'global' FOR UPDATE`;
  const existingSettings = await tx.aiCreditSettings.findUnique({ where: { id: "global" } });
  const completed = await tx.aiCreditLedger.findFirst({ where: { reference: CONVERSION_REFERENCE, kind: CONVERSION_KIND } });
  if (completed) {
    if (existingSettings.billingVersion < 2) {
      await tx.aiCreditSettings.update({
        where: { id: "global" },
        data: getCurrentSettings(existingSettings),
      });
      return { converted: false, settingsRepaired: true };
    }
    return { converted: false, settingsRepaired: false };
  }

  const oldPrice = existingSettings?.pricePerCreditKobo || LEGACY_DEFAULT_PRICE_PER_CREDIT_KOBO;
  const inventory = await tx.aiCreditInventory.upsert({
    where: { id: "global" },
    create: { id: "global" },
    update: {},
  });
  const pendingPurchases = await tx.aiCreditPurchase.findMany({
    where: { status: "pending" },
    select: { id: true, credits: true },
  });
  const oldPendingCredits = pendingPurchases.reduce((total, purchase) => total + purchase.credits, 0);
  if (inventory.reservedCredits < oldPendingCredits) {
    throw new Error("Pending purchases exceed reserved platform inventory; resolve the reserve mismatch before token-credit conversion.");
  }
  const orphanedReservedCredits = inventory.reservedCredits - oldPendingCredits;

  const convertedUsers = await tx.$queryRaw`
    WITH previous AS MATERIALIZED (
      SELECT id, "aiCredits" AS old_credits FROM "User"
    ), updated AS (
      UPDATE "User" AS account
      SET "aiCredits" = FLOOR(previous.old_credits::numeric * ${oldPrice} / ${NEW_PRICE_PER_CREDIT_KOBO})::integer
      FROM previous
      WHERE account.id = previous.id
      RETURNING account.id, account."aiCredits" AS new_credits
    )
    SELECT updated.id, previous.old_credits AS "oldCredits", updated.new_credits AS "newCredits"
    FROM updated JOIN previous ON previous.id = updated.id
  `;
  const userConversionEntries = convertedUsers
    .filter((account) => account.oldCredits !== account.newCredits)
    .map((account) => ({
      userId: account.id,
      kind: "token_balance_conversion_v1",
      userCreditsDelta: account.newCredits - account.oldCredits,
      reference: `${CONVERSION_REFERENCE}:user:${account.id}`,
      reason: `One-time value conversion from ${account.oldCredits} old credits at ${oldPrice} kobo each to ${account.newCredits} Inkflow credits at ${NEW_PRICE_PER_CREDIT_KOBO} kobo each.`,
    }));
  for (let index = 0; index < userConversionEntries.length; index += 5000) {
    await tx.aiCreditLedger.createMany({ data: userConversionEntries.slice(index, index + 5000) });
  }

  let newPendingCredits = 0;
  for (const purchase of pendingPurchases) {
    const credits = convertAmount(purchase.credits, oldPrice);
    newPendingCredits += credits;
    await tx.aiCreditPurchase.update({ where: { id: purchase.id }, data: { credits } });
  }

  const availableBeforeConversion = inventory.availableCredits + orphanedReservedCredits;
  const newAvailableCredits = convertAmount(availableBeforeConversion, oldPrice);
  await tx.aiCreditInventory.update({
    where: { id: inventory.id },
    data: { availableCredits: newAvailableCredits, reservedCredits: newPendingCredits },
  });
  await tx.aiCreditLedger.create({
    data: {
      kind: CONVERSION_KIND,
      availableDelta: newAvailableCredits - inventory.availableCredits,
      reservedDelta: newPendingCredits - inventory.reservedCredits,
      reference: `${CONVERSION_REFERENCE}:inventory`,
      reason: `One-time inventory conversion at ${oldPrice}/${NEW_PRICE_PER_CREDIT_KOBO} kobo per credit; pending purchases converted individually and ${orphanedReservedCredits} unclaimed reserved credits returned to available stock.`,
    },
  });

  const settingsData = getCurrentSettings(existingSettings);
  await tx.aiCreditSettings.upsert({
    where: { id: "global" },
    create: { id: "global", ...settingsData },
    update: settingsData,
  });

  const oldUserCredits = convertedUsers.reduce((total, user) => total + user.oldCredits, 0);
  const newUserCredits = convertedUsers.reduce((total, user) => total + user.newCredits, 0);
  await tx.aiCreditLedger.create({
    data: {
      kind: CONVERSION_KIND,
      reference: CONVERSION_REFERENCE,
      reason: `Completed v1 conversion: old price ${oldPrice} kobo, new price ${NEW_PRICE_PER_CREDIT_KOBO} kobo; users ${convertedUsers.length}, balances ${oldUserCredits}->${newUserCredits}; available stock ${inventory.availableCredits}->${newAvailableCredits}; pending purchases ${oldPendingCredits}->${newPendingCredits}; orphaned reservation released ${orphanedReservedCredits}.`,
    },
  });
  return { converted: true, users: convertedUsers.length, oldUserCredits, newUserCredits, oldPendingCredits, newPendingCredits };
}, { maxWait: 30000, timeout: 300000 });

module.exports = { convertLegacyAiCredits };
