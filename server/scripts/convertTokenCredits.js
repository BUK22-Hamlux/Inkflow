const prisma = require("../lib/prisma");
const { convertLegacyAiCredits } = require("../lib/tokenCreditConversion");

convertLegacyAiCredits()
  .then((result) => {
    if (result.converted) console.log("Token-credit conversion completed.");
    else if (result.settingsRepaired) console.log("Existing conversion found; billing settings were repaired without converting balances again.");
    else console.log("Token-credit conversion was already completed.");
    if (result.converted) console.log(JSON.stringify(result));
  })
  .catch((error) => {
    console.error("Token-credit conversion failed:", error.message);
    process.exitCode = 1;
  })
  .finally(async () => prisma.$disconnect());
