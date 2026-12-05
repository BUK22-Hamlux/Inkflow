const express = require("express");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const authenticate = require("../middleware/auth");
const requireAdmin = require("../middleware/requireAdmin");
const prisma = require("../lib/prisma");
const { ensureCreditRecords } = require("../lib/creditSettings");
const { getPricingSnapshot } = require("../lib/aiPricing");

const router = express.Router();
const MAX_ADJUSTMENT = 10000000;

router.post("/auth/login", async (req, res) => {
  const email = typeof req.body?.email === "string" ? req.body.email.trim().toLowerCase() : "";
  const password = req.body?.password;
  if (!email || typeof password !== "string" || !password) {
    return res.status(400).json({ error: "Email and password are required." });
  }

  try {
    const user = await prisma.user.findUnique({ where: { email } });
    if (!user || user.role !== "admin" || user.disabledAt || !(await bcrypt.compare(password, user.password))) {
      return res.status(401).json({ error: "Administrator sign-in failed." });
    }
    const token = jwt.sign({ userId: user.id, email: user.email, role: user.role }, process.env.JWT_SECRET, { expiresIn: "2h" });
    return res.json({
      token,
      user: { id: user.id, email: user.email, name: user.name, role: user.role, aiCredits: user.aiCredits },
    });
  } catch (error) {
    console.error("Administrator sign-in failed:", error.message);
    return res.status(500).json({ error: "Could not sign in to the admin dashboard." });
  }
});

router.use(authenticate, requireAdmin);

router.get("/overview", async (req, res) => {
  try {
    const { settings, inventory } = await ensureCreditRecords();
    const [userCount, activeUserCount, userCredits, successfulPayments, pendingPayments, generationUsage, pricing] = await Promise.all([
      prisma.user.count({ where: { role: "user" } }),
      prisma.user.count({ where: { role: "user", disabledAt: null } }),
      prisma.user.aggregate({ where: { role: "user" }, _sum: { aiCredits: true } }),
      prisma.aiCreditPurchase.aggregate({ where: { status: "success" }, _sum: { amountKobo: true }, _count: true }),
      prisma.aiCreditPurchase.count({ where: { status: "pending" } }),
      prisma.aiGeneration.aggregate({
        where: { createdAt: { gte: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000) } },
        _sum: { creditsUsed: true, providerCostKobo: true, inputTokens: true, outputTokens: true, thinkingTokens: true, toolUseTokens: true },
        _count: true,
      }),
      getPricingSnapshot(prisma, settings),
    ]);
    return res.json({
      users: { total: userCount, active: activeUserCount, creditsHeld: userCredits._sum.aiCredits || 0 },
      inventory: { availableCredits: inventory.availableCredits, reservedCredits: inventory.reservedCredits },
      payments: {
        successfulCount: successfulPayments._count,
        verifiedAmountKobo: successfulPayments._sum.amountKobo || 0,
        pendingCount: pendingPayments,
      },
      settings: {
        pricePerCreditKobo: settings.pricePerCreditKobo,
        minimumCredits: settings.minimumCredits,
        maximumCredits: settings.maximumCredits,
        billingVersion: settings.billingVersion,
        updatedAt: settings.updatedAt,
        ...pricing,
      },
      aiUsage30Days: {
        generations: generationUsage._count,
        creditsUsed: generationUsage._sum.creditsUsed || 0,
        providerCostKobo: generationUsage._sum.providerCostKobo || 0,
        inputTokens: generationUsage._sum.inputTokens || 0,
        outputTokens: generationUsage._sum.outputTokens || 0,
      },
    });
  } catch (error) {
    console.error("Admin overview failed:", error.message);
    return res.status(500).json({ error: "Could not load the admin overview." });
  }
});

router.get("/ai-usage", async (req, res) => {
  const days = [7, 30, 90].includes(Number(req.query.days)) ? Number(req.query.days) : 30;
  const since = new Date();
  since.setDate(since.getDate() - days + 1);
  since.setHours(0, 0, 0, 0);
  try {
    const rows = await prisma.aiGeneration.findMany({
      where: { createdAt: { gte: since } },
      orderBy: { createdAt: "asc" },
      take: 10000,
      select: {
        id: true, model: true, status: true, inputTokens: true, outputTokens: true,
        thinkingTokens: true, toolUseTokens: true, creditsUsed: true, providerCostKobo: true, durationMs: true,
        createdAt: true, user: { select: { email: true } },
      },
    });
    const daily = new Map();
    for (let offset = 0; offset < days; offset += 1) {
      const day = new Date(since);
      day.setDate(since.getDate() + offset);
      daily.set(day.toISOString().slice(0, 10), { day: day.toISOString().slice(0, 10), generations: 0, creditsUsed: 0, providerCostKobo: 0 });
    }
    const totals = rows.reduce((sum, row) => {
      const bucket = daily.get(row.createdAt.toISOString().slice(0, 10));
      if (bucket) {
        bucket.generations += 1;
        bucket.creditsUsed += row.creditsUsed;
        bucket.providerCostKobo += row.providerCostKobo;
      }
      sum.generations += 1;
      sum.creditsUsed += row.creditsUsed;
      sum.providerCostKobo += row.providerCostKobo;
      sum.inputTokens += row.inputTokens;
      sum.outputTokens += row.outputTokens;
      sum.thinkingTokens += row.thinkingTokens;
      sum.toolUseTokens += row.toolUseTokens;
      return sum;
    }, { generations: 0, creditsUsed: 0, providerCostKobo: 0, inputTokens: 0, outputTokens: 0, thinkingTokens: 0, toolUseTokens: 0 });
    return res.json({ days, totals, daily: [...daily.values()], recent: rows.slice(-50).reverse() });
  } catch (error) {
    console.error("Admin AI usage lookup failed:", error.message);
    return res.status(500).json({ error: "Could not load AI usage data." });
  }
});

router.get("/users", async (req, res) => {
  const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, Number.parseInt(req.query.limit, 10) || 25));
  const search = typeof req.query.search === "string" ? req.query.search.trim().slice(0, 100) : "";
  const where = {
    role: "user",
    ...(search ? {
      OR: [
        { email: { contains: search, mode: "insensitive" } },
        { name: { contains: search, mode: "insensitive" } },
      ],
    } : {}),
  };

  try {
    const [users, total] = await Promise.all([
      prisma.user.findMany({
        where,
        select: { id: true, email: true, name: true, aiCredits: true, createdAt: true, disabledAt: true },
        orderBy: { createdAt: "desc" },
        skip: (page - 1) * limit,
        take: limit,
      }),
      prisma.user.count({ where }),
    ]);
    return res.json({ users, page, limit, total });
  } catch (error) {
    console.error("Admin user list failed:", error.message);
    return res.status(500).json({ error: "Could not load users." });
  }
});

router.put("/settings/credits", async (req, res) => {
  const { pricePerCreditKobo, minimumCredits, maximumCredits } = req.body || {};
  if (!Number.isInteger(pricePerCreditKobo) || pricePerCreditKobo < 1 || pricePerCreditKobo > 100000000
    || !Number.isInteger(minimumCredits) || minimumCredits < 1 || minimumCredits > MAX_ADJUSTMENT
    || !Number.isInteger(maximumCredits) || maximumCredits < minimumCredits || maximumCredits > MAX_ADJUSTMENT) {
    return res.status(400).json({ error: "Enter a valid price and purchase limits." });
  }

  try {
    const { settings: currentSettings } = await ensureCreditRecords();
    if (currentSettings.billingVersion < 2) {
      return res.status(409).json({ error: "Run the one-time credit conversion before changing credit pricing." });
    }
    const pricing = await getPricingSnapshot(prisma, currentSettings);
    if (pricing.recommendedPricePerCreditKobo && pricePerCreditKobo < pricing.recommendedPricePerCreditKobo) {
      return res.status(400).json({
        error: `Price is below the current cost-safe minimum of ₦${(pricing.recommendedPricePerCreditKobo / 100).toFixed(2)} per credit.`,
      });
    }
    const settings = await prisma.aiCreditSettings.upsert({
      where: { id: "global" },
      create: { id: "global", pricePerCreditKobo, minimumCredits, maximumCredits, updatedBy: req.user.userId },
      update: { pricePerCreditKobo, minimumCredits, maximumCredits, updatedBy: req.user.userId },
    });
    await prisma.adminAuditLog.create({
      data: {
        actorUserId: req.user.userId,
        action: "credit_settings_updated",
        summary: `Updated credit price and purchase limits to ${pricePerCreditKobo} kobo, ${minimumCredits}-${maximumCredits} credits.`,
      },
    });
    return res.json({ settings });
  } catch (error) {
    console.error("Admin credit settings update failed:", error.message);
    return res.status(500).json({ error: "Could not update credit settings." });
  }
});

router.post("/inventory/restock", async (req, res) => {
  const credits = req.body?.credits;
  const reason = typeof req.body?.reason === "string" ? req.body.reason.trim().slice(0, 300) : "";
  if (!Number.isInteger(credits) || credits < 1 || credits > MAX_ADJUSTMENT || !reason) {
    return res.status(400).json({ error: "Enter a valid credit amount and a reason for the restock." });
  }

  try {
    const inventory = await prisma.$transaction(async (tx) => {
      const current = await tx.aiCreditInventory.upsert({
        where: { id: "global" }, create: { id: "global" }, update: {},
      });
      const updated = await tx.aiCreditInventory.update({
        where: { id: current.id }, data: { availableCredits: { increment: credits } },
      });
      await tx.aiCreditLedger.create({
        data: { actorUserId: req.user.userId, kind: "inventory_restock", availableDelta: credits, reason },
      });
      await tx.adminAuditLog.create({
        data: { actorUserId: req.user.userId, action: "inventory_restocked", summary: `Added ${credits.toLocaleString()} credits to the reserve: ${reason}` },
      });
      return updated;
    });
    return res.status(201).json({ inventory });
  } catch (error) {
    console.error("Admin inventory restock failed:", error.message);
    return res.status(500).json({ error: "Could not add credits to the reserve." });
  }
});

router.post("/users/:userId/grant-credits", async (req, res) => {
  const credits = req.body?.credits;
  const reason = typeof req.body?.reason === "string" ? req.body.reason.trim().slice(0, 300) : "";
  if (!Number.isInteger(credits) || credits < 1 || credits > MAX_ADJUSTMENT || !reason) {
    return res.status(400).json({ error: "Enter a valid credit amount and a reason for the grant." });
  }

  try {
    const outcome = await prisma.$transaction(async (tx) => {
      const target = await tx.user.findUnique({ where: { id: req.params.userId }, select: { id: true, role: true, disabledAt: true } });
      if (!target || target.role !== "user" || target.disabledAt) return { error: "Active user account was not found.", status: 404 };
      const stock = await tx.aiCreditInventory.updateMany({
        where: { id: "global", availableCredits: { gte: credits } },
        data: { availableCredits: { decrement: credits } },
      });
      if (stock.count !== 1) return { error: "There are not enough credits in the platform reserve.", status: 409 };

      const updatedUser = await tx.user.update({ where: { id: target.id }, data: { aiCredits: { increment: credits } }, select: { id: true, email: true, aiCredits: true } });
      await tx.aiCreditLedger.create({
        data: { userId: target.id, actorUserId: req.user.userId, kind: "admin_grant", userCreditsDelta: credits, availableDelta: -credits, reason },
      });
      await tx.adminAuditLog.create({
        data: { actorUserId: req.user.userId, targetUserId: target.id, action: "credits_granted", summary: `Granted ${credits.toLocaleString()} credits to ${updatedUser.email}: ${reason}` },
      });
      return { user: updatedUser };
    });
    if (outcome.error) return res.status(outcome.status).json({ error: outcome.error });
    return res.json(outcome);
  } catch (error) {
    console.error("Admin credit grant failed:", error.message);
    return res.status(500).json({ error: "Could not grant credits." });
  }
});

router.patch("/users/:userId/status", async (req, res) => {
  const disabled = req.body?.disabled;
  if (typeof disabled !== "boolean") return res.status(400).json({ error: "Choose whether to deactivate or reactivate the account." });

  try {
    const target = await prisma.user.findUnique({ where: { id: req.params.userId }, select: { id: true, email: true, role: true } });
    if (!target || target.role !== "user") return res.status(404).json({ error: "User account was not found." });
    const user = await prisma.user.update({
      where: { id: target.id },
      data: { disabledAt: disabled ? new Date() : null },
      select: { id: true, email: true, disabledAt: true },
    });
    await prisma.adminAuditLog.create({
      data: {
        actorUserId: req.user.userId,
        targetUserId: target.id,
        action: disabled ? "user_deactivated" : "user_reactivated",
        summary: `${disabled ? "Deactivated" : "Reactivated"} ${target.email}. Account and payment records were retained.`,
      },
    });
    return res.json({ user });
  } catch (error) {
    console.error("Admin account status update failed:", error.message);
    return res.status(500).json({ error: "Could not update account status." });
  }
});

router.get("/purchases", async (req, res) => {
  const limit = Math.min(100, Math.max(1, Number.parseInt(req.query.limit, 10) || 50));
  try {
    const purchases = await prisma.aiCreditPurchase.findMany({
      take: limit,
      orderBy: { createdAt: "desc" },
      select: { reference: true, credits: true, amountKobo: true, currency: true, status: true, createdAt: true, paidAt: true, user: { select: { id: true, email: true } } },
    });
    return res.json({ purchases });
  } catch (error) {
    console.error("Admin payment list failed:", error.message);
    return res.status(500).json({ error: "Could not load payment records." });
  }
});

router.get("/audit", async (req, res) => {
  try {
    const entries = await prisma.adminAuditLog.findMany({ take: 50, orderBy: { createdAt: "desc" } });
    return res.json({ entries });
  } catch (error) {
    console.error("Admin audit history failed:", error.message);
    return res.status(500).json({ error: "Could not load admin activity." });
  }
});

module.exports = router;
