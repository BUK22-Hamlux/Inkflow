const jwt = require("jsonwebtoken");
const prisma = require("../lib/prisma");

const authenticate = async (req, res, next) => {
  const [scheme, token] = (req.get("Authorization") || "").split(" ");

  if (scheme !== "Bearer" || !token) {
    return res.status(401).json({ error: "Authentication is required." });
  }

  let decoded;
  try {
    decoded = jwt.verify(token, process.env.JWT_SECRET);
  } catch {
    return res.status(401).json({ error: "Your session is invalid or has expired." });
  }

  try {
    const user = await prisma.user.findUnique({
      where: { id: decoded.userId },
      select: { id: true, role: true, disabledAt: true },
    });
    if (!user || user.disabledAt) {
      return res.status(401).json({ error: "This account is unavailable." });
    }
    req.user = { ...decoded, role: user.role };
    return next();
  } catch (error) {
    console.error("Authentication account lookup failed:", error.message);
    return res.status(503).json({ error: "Could not verify your account right now." });
  }
};

module.exports = authenticate;
