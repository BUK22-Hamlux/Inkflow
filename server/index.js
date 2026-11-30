require("dotenv").config();

const cors = require("cors");
const express = require("express");
const authRoutes = require("./routes/auth");
const documentRoutes = require("./routes/documents");
const aiRoutes = require("./routes/ai");
const paymentRoutes = require("./routes/payments");
const adminRoutes = require("./routes/admin");

const app = express();
const port = Number(process.env.PORT) || 5000;
const clientOrigin = process.env.FRONTEND_URL
  ? new URL(process.env.FRONTEND_URL).origin
  : "http://localhost:5173";

app.use(cors({ origin: clientOrigin }));
app.use(express.json({
  limit: "10mb",
  verify: (req, res, buffer) => {
    if (req.originalUrl === "/api/payments/webhook") req.rawBody = Buffer.from(buffer);
  },
}));
app.get("/health", (req, res) => res.json({ status: "ok" }));
app.use("/api/auth", authRoutes);
app.use("/api/documents", documentRoutes);
app.use("/api/ai", aiRoutes);
app.use("/api/payments", paymentRoutes);
app.use("/api/admin", adminRoutes);

const reconciliationTimer = setInterval(() => {
  paymentRoutes.reconcilePendingPurchases().catch((error) => {
    console.error("Scheduled payment reconciliation failed:", error.message);
  });
}, 60 * 1000);
reconciliationTimer.unref();

app.listen(port, "0.0.0.0", () => {
  console.log(`Inkflow API listening on port ${port}`);
});
