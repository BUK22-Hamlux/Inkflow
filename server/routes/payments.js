const crypto = require("crypto");
const express = require("express");
const authenticate = require("../middleware/auth");
const prisma = require("../lib/prisma");
const { ensureCreditRecords } = require("../lib/creditSettings");
const { getPricingSnapshot, calculateRecommendedPriceKobo } = require("../lib/aiPricing");

const router = express.Router();
const secretKey = () => process.env.PAYSTACK_SECRET_KEY;

const verifyWebhookSignature = (rawBody, request) => {
  const legacySignature = request.get("x-paystack-signature");
  if (legacySignature && secretKey() && /^[0-9a-f]{128}$/i.test(legacySignature)) {
    const expected = crypto.createHmac("sha512", secretKey()).update(rawBody).digest();
    if (crypto.timingSafeEqual(expected, Buffer.from(legacySignature, "hex"))) return true;
  }

  const signatureHeader = request.get("paystack-signature");
  const webhookSecret = process.env.PAYSTACK_WEBHOOK_SECRET;
  if (!signatureHeader || !webhookSecret) return false;

  let timestamp;
  const signatures = [];
  for (const part of signatureHeader.split(",")) {
    const separator = part.indexOf("=");
    if (separator < 0) continue;
    const key = part.slice(0, separator).trim();
    const value = part.slice(separator + 1).trim();
    if (key === "t" && timestamp === undefined && /^\d+$/.test(value)) timestamp = Number(value);
    if (key === "v1") {
      const colon = value.indexOf(":");
      if (colon >= 0) signatures.push(value.slice(colon + 1));
    }
  }
  if (!timestamp || Math.abs(Date.now() / 1000 - timestamp) > 300) return false;
  const expected = crypto.createHmac("sha512", webhookSecret).update(`${timestamp}.`).update(rawBody).digest();
  return signatures.some((signature) => /^[0-9a-f]{128}$/.test(signature)
    && crypto.timingSafeEqual(expected, Buffer.from(signature, "hex")));
};

const terminalPaymentStatuses = new Set(["failed", "abandoned", "reversed", "timeout"]);

const releaseReservation = async (reference, reason, status = "failed") => prisma.$transaction(async (tx) => {
  if (!terminalPaymentStatuses.has(status)) throw new Error("Cannot release inventory for a non-terminal payment status.");
  const purchase = await tx.aiCreditPurchase.findUnique({ where: { reference } });
  if (!purchase) return false;
  const changed = await tx.aiCreditPurchase.updateMany({
    where: { id: purchase.id, status: "pending" },
    data: { status },
  });
  if (changed.count !== 1) return false;

  const inventoryUpdate = await tx.aiCreditInventory.updateMany({
    where: { id: "global", reservedCredits: { gte: purchase.credits } },
    data: {
      reservedCredits: { decrement: purchase.credits },
      availableCredits: { increment: purchase.credits },
    },
  });
  if (inventoryUpdate.count !== 1) throw new Error("Could not release reserved credit inventory.");
  await tx.aiCreditLedger.create({
    data: {
      userId: purchase.userId,
      kind: `purchase_${status}`,
      availableDelta: purchase.credits,
      reservedDelta: -purchase.credits,
      reference,
      reason,
    },
  });
  return true;
});

const creditVerifiedPurchase = async (reference, transaction) => {
  const purchase = await prisma.aiCreditPurchase.findUnique({
    where: { reference },
    include: { user: { select: { id: true, email: true } } },
  });
  if (!purchase) return { error: "Purchase was not found.", status: 404 };
  if (transaction.reference !== purchase.reference
    || transaction.status !== "success"
    || transaction.amount !== purchase.amountKobo
    || transaction.currency !== purchase.currency
    || typeof transaction.customer?.email !== "string"
    || transaction.customer.email.toLowerCase() !== purchase.user.email.toLowerCase()) {
    return { error: "Payment verification did not match this purchase.", status: 409 };
  }

  return prisma.$transaction(async (tx) => {
    const claimed = await tx.aiCreditPurchase.updateMany({
      where: { id: purchase.id, status: "pending" },
      data: {
        status: "success",
        paystackTransactionId: transaction.id == null ? null : String(transaction.id),
        paidAt: transaction.paid_at ? new Date(transaction.paid_at) : new Date(),
      },
    });

    if (claimed.count === 1) {
      const reserved = await tx.aiCreditInventory.updateMany({
        where: { id: "global", reservedCredits: { gte: purchase.credits } },
        data: { reservedCredits: { decrement: purchase.credits } },
      });
      if (reserved.count !== 1) throw new Error("Reserved credit inventory is inconsistent.");
      await tx.user.update({ where: { id: purchase.userId }, data: { aiCredits: { increment: purchase.credits } } });
      await tx.aiCreditLedger.create({
        data: {
          userId: purchase.userId,
          kind: "purchase_fulfilled",
          userCreditsDelta: purchase.credits,
          reservedDelta: -purchase.credits,
          reference,
          reason: "Verified Paystack payment",
        },
      });
    }

    const [updatedPurchase, inventory, user] = await Promise.all([
      tx.aiCreditPurchase.findUnique({ where: { id: purchase.id }, select: { status: true, credits: true } }),
      tx.aiCreditInventory.findUnique({ where: { id: "global" }, select: { availableCredits: true, reservedCredits: true } }),
      tx.user.findUnique({ where: { id: purchase.userId }, select: { aiCredits: true } }),
    ]);
    return {
      credited: updatedPurchase.status === "success",
      creditsAdded: updatedPurchase.status === "success" ? updatedPurchase.credits : 0,
      aiCredits: user.aiCredits,
      inventory,
    };
  });
};

router.post("/webhook", async (req, res) => {
  if (!Buffer.isBuffer(req.rawBody) || !verifyWebhookSignature(req.rawBody, req)) {
    return res.status(401).json({ error: "Invalid Paystack webhook signature." });
  }
  const event = req.body;
  if (!event || typeof event !== "object") return res.status(400).json({ error: "Invalid webhook payload." });
  if (event.event !== "charge.success") return res.sendStatus(200);
  const reference = event.data?.reference;
  if (typeof reference !== "string") return res.sendStatus(200);

  try {
    const result = await creditVerifiedPurchase(reference, event.data);
    if (result.error && result.status !== 404) return res.status(result.status).json({ error: result.error });
    return res.sendStatus(200);
  } catch (error) {
    console.error("Paystack webhook processing failed:", error.message);
    return res.status(500).json({ error: "Webhook processing failed." });
  }
});

router.use(authenticate);

router.get("/balance", async (req, res) => {
  try {
    const user = await prisma.user.findUnique({ where: { id: req.user.userId }, select: { aiCredits: true } });
    if (!user) return res.status(404).json({ error: "Account was not found." });
    return res.json({ aiCredits: user.aiCredits });
  } catch (error) {
    console.error("AI credit balance lookup failed:", error.message);
    return res.status(500).json({ error: "Could not load AI credit balance." });
  }
});

router.get("/config", async (req, res) => {
  try {
    const { settings, inventory } = await ensureCreditRecords();
    const pricing = await getPricingSnapshot(prisma, settings);
    return res.json({
      pricePerCreditKobo: settings.pricePerCreditKobo,
      minimumCredits: settings.minimumCredits,
      maximumCredits: settings.maximumCredits,
      availableCredits: inventory.availableCredits,
      weightedTokensPerCredit: settings.weightedTokensPerCredit,
      outputTokenWeight: settings.outputTokenWeight,
      recommendedPricePerCreditKobo: pricing.recommendedPricePerCreditKobo,
      fxNgnPerUsd: pricing.fxNgnPerUsd,
      fxRateUpdatedAt: pricing.fxRateUpdatedAt,
      billingVersion: settings.billingVersion,
    });
  } catch (error) {
    console.error("AI credit purchase config lookup failed:", error.message);
    return res.status(500).json({ error: "Could not load AI credit purchase settings." });
  }
});

router.post("/initialize", async (req, res) => {
  const credits = req.body?.credits;
  const expectedPricePerCreditKobo = req.body?.expectedPricePerCreditKobo;
  const expectedUserId = typeof req.body?.expectedUserId === "string" ? req.body.expectedUserId : null;
  if (!Number.isInteger(credits) || credits < 1) {
    return res.status(400).json({ error: "Enter a whole number of AI credits." });
  }
  if (expectedUserId && expectedUserId !== req.user.userId) {
    return res.status(409).json({ error: "Your signed-in account changed. Please refresh and start checkout again." });
  }
  if (!secretKey()) return res.status(503).json({ error: "Paystack is not configured on the server." });

  try {
    const user = await prisma.user.findUnique({ where: { id: req.user.userId }, select: { id: true, email: true } });
    if (!user) return res.status(404).json({ error: "Account was not found." });

    const reservation = await prisma.$transaction(async (tx) => {
      const { settings, inventory } = await ensureCreditRecords(tx);
      if (credits < settings.minimumCredits || credits > settings.maximumCredits) {
        return {
          error: `Purchase limits changed. Choose between ${settings.minimumCredits} and ${settings.maximumCredits} AI credits.`,
          status: 409,
          config: {
            pricePerCreditKobo: settings.pricePerCreditKobo,
            minimumCredits: settings.minimumCredits,
            maximumCredits: settings.maximumCredits,
            availableCredits: inventory.availableCredits,
          },
        };
      }
      if (settings.billingVersion < 2) {
        return { error: "The AI credit update is being prepared. Please try again later.", status: 503 };
      }
      const safePrice = calculateRecommendedPriceKobo(settings);
      if (safePrice && settings.pricePerCreditKobo < safePrice) {
        return {
          error: `Credit pricing is being updated. Please try again after the administrator sets at least ₦${(safePrice / 100).toFixed(2)} per credit.`,
          status: 503,
        };
      }
      if (Number.isInteger(expectedPricePerCreditKobo) && expectedPricePerCreditKobo !== settings.pricePerCreditKobo) {
        return {
          error: "The credit price changed while this modal was open. The updated total is shown; review it and try again.",
          status: 409,
          config: {
            pricePerCreditKobo: settings.pricePerCreditKobo,
            minimumCredits: settings.minimumCredits,
            maximumCredits: settings.maximumCredits,
            availableCredits: inventory.availableCredits,
          },
        };
      }
      const amountKobo = credits * settings.pricePerCreditKobo;
      if (!Number.isSafeInteger(amountKobo) || amountKobo <= 0) {
        return { error: "The requested purchase amount is invalid.", status: 400 };
      }
      const reserved = await tx.aiCreditInventory.updateMany({
        where: { id: inventory.id, availableCredits: { gte: credits } },
        data: {
          availableCredits: { decrement: credits },
          reservedCredits: { increment: credits },
        },
      });
      if (reserved.count !== 1) {
        return { error: `Only ${inventory.availableCredits.toLocaleString()} credits are currently available.`, status: 409 };
      }

      const reference = `inkflow-${crypto.randomBytes(16).toString("hex")}`;
      const purchase = await tx.aiCreditPurchase.create({
        data: { reference, credits, amountKobo, userId: user.id },
      });
      await tx.aiCreditLedger.create({
        data: {
          userId: user.id,
          kind: "purchase_reserved",
          availableDelta: -credits,
          reservedDelta: credits,
          reference,
          reason: "Credits held during Paystack checkout",
        },
      });
      return { purchase, amountKobo };
    });
    if (reservation.error) {
      return res.status(reservation.status).json({ error: reservation.error, config: reservation.config });
    }

    const callbackUrl = new URL(process.env.PAYSTACK_CALLBACK_URL || "/?payment=return", process.env.FRONTEND_URL || "http://localhost:5173");
    callbackUrl.searchParams.set("payment", "return");
    let paystackResponse;
    try {
      paystackResponse = await fetch("https://api.paystack.co/transaction/initialize", {
        method: "POST",
        headers: { Authorization: `Bearer ${secretKey()}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          email: user.email,
          amount: String(reservation.amountKobo),
          currency: "NGN",
          reference: reservation.purchase.reference,
          callback_url: callbackUrl.toString(),
          channels: ["card", "bank", "bank_transfer", "ussd"],
          metadata: { userId: user.id, purchaseId: reservation.purchase.id, credits },
        }),
      });
    } catch {
      await releaseReservation(reservation.purchase.reference, "Paystack initialization could not be reached");
      return res.status(502).json({ error: "Could not reach Paystack. No charge was made; try again." });
    }

    const result = await paystackResponse.json().catch(() => ({}));
    if (!paystackResponse.ok || !result.status || !result.data?.authorization_url) {
      await releaseReservation(reservation.purchase.reference, "Paystack rejected transaction initialization");
      console.error("Paystack transaction initialization was rejected.", { status: paystackResponse.status });
      return res.status(502).json({ error: "Paystack could not start this payment. Please try again." });
    }

    return res.status(201).json({
      reference: reservation.purchase.reference,
      authorizationUrl: result.data.authorization_url,
      credits,
      amountKobo: reservation.amountKobo,
    });
  } catch (error) {
    console.error("AI credit purchase initialization failed:", error.message);
    return res.status(500).json({ error: "Could not start your AI credit purchase." });
  }
});

router.get("/verify/:reference", async (req, res) => {
  const { reference } = req.params;
  if (!/^[a-zA-Z0-9=.-]{1,100}$/.test(reference)) return res.status(400).json({ error: "Invalid payment reference." });
  if (!secretKey()) return res.status(503).json({ error: "Paystack is not configured on the server." });

  try {
    const purchase = await prisma.aiCreditPurchase.findUnique({
      where: { reference },
      select: { userId: true, status: true, credits: true, user: { select: { aiCredits: true } } },
    });
    if (!purchase || purchase.userId !== req.user.userId) return res.status(404).json({ error: "Payment reference was not found." });
    if (purchase.status === "success") {
      return res.json({ credited: true, creditsAdded: purchase.credits, aiCredits: purchase.user.aiCredits, status: "success" });
    }
    if (purchase.status !== "pending") {
      return res.json({ credited: false, aiCredits: purchase.user.aiCredits, status: purchase.status });
    }

    const response = await fetch(`https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`, {
      headers: { Authorization: `Bearer ${secretKey()}` },
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok || !result.status || !result.data) return res.status(502).json({ error: "Could not verify this payment with Paystack." });

    const paymentStatus = result.data.status || "pending";
    if (paymentStatus !== "success") {
      if (terminalPaymentStatuses.has(paymentStatus)) {
        await releaseReservation(reference, `Paystack payment status: ${paymentStatus}`, paymentStatus);
      }
      const currentUser = await prisma.user.findUnique({ where: { id: req.user.userId }, select: { aiCredits: true } });
      return res.json({ credited: false, aiCredits: currentUser.aiCredits, status: paymentStatus });
    }

    const credited = await creditVerifiedPurchase(reference, result.data);
    if (credited.error) return res.status(credited.status).json({ error: credited.error });
    return res.json({ ...credited, status: "success" });
  } catch (error) {
    console.error("Paystack payment verification failed:", error.message);
    return res.status(500).json({ error: "Could not verify this payment." });
  }
});

const reconcilePendingPurchases = async () => {
  if (!secretKey()) return;
  const cutoff = new Date(Date.now() - 2 * 60 * 1000);
  const purchases = await prisma.aiCreditPurchase.findMany({
    where: { status: "pending", updatedAt: { lt: cutoff } },
    select: { reference: true },
    orderBy: { updatedAt: "asc" },
    take: 25,
  });

  for (const purchase of purchases) {
    try {
      const response = await fetch(`https://api.paystack.co/transaction/verify/${encodeURIComponent(purchase.reference)}`, {
        headers: { Authorization: `Bearer ${secretKey()}` },
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok || !result.status || !result.data) continue;

      const status = result.data.status || "pending";
      if (status === "success") {
        const outcome = await creditVerifiedPurchase(purchase.reference, result.data);
        if (outcome.error) console.error("Pending purchase reconciliation mismatch:", outcome.error);
      } else if (terminalPaymentStatuses.has(status)) {
        await releaseReservation(purchase.reference, `Paystack payment status: ${status}`, status);
      } else {
        await prisma.aiCreditPurchase.updateMany({
          where: { reference: purchase.reference, status: "pending" },
          data: { updatedAt: new Date() },
        });
      }
    } catch (error) {
      console.error("Pending purchase reconciliation failed:", error.message);
    }
  }
};

router.reconcilePendingPurchases = reconcilePendingPurchases;

module.exports = router;
