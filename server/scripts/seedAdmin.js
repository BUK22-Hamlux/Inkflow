require("dotenv").config();

const bcrypt = require("bcryptjs");
const prisma = require("../lib/prisma");

const seedAdmin = async () => {
  const email = process.env.ADMIN_EMAIL?.trim().toLowerCase();
  const password = process.env.ADMIN_PASSWORD;
  if (!email || !password || password.length < 12) {
    throw new Error("Set ADMIN_EMAIL and an ADMIN_PASSWORD of at least 12 characters in server/.env.");
  }

  const hashedPassword = await bcrypt.hash(password, 12);
  await prisma.user.upsert({
    where: { email },
    create: { email, password: hashedPassword, name: "Inkflow Admin", role: "admin" },
    update: { password: hashedPassword, role: "admin", disabledAt: null },
  });

  await prisma.aiCreditSettings.upsert({
    where: { id: "global" },
    create: { id: "global" },
    update: {},
  });
  await prisma.aiCreditInventory.upsert({
    where: { id: "global" },
    create: { id: "global" },
    update: {},
  });

  console.log("Administrator account is ready.");
};

seedAdmin()
  .catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
