import "dotenv/config";
import { AccountsService } from "../src/accounts/accounts.service";
import { PrismaService } from "../src/prisma/prisma.service";
const db = new PrismaService();
const accounts = new AccountsService(db);
async function seed() {
  for (const [id, name] of [
    ["maya", "Maya Chen"],
    ["omar", "Omar Hassan"],
    ["sofia", "Sofia Rivera"],
  ]) {
    await db.account.upsert({
      where: { id },
      create: { id, name },
      update: {},
    });
    const samples = [
      [10000, "Monthly allowance"],
      [-400, "Document analysis"],
      [-650, "Voice synthesis"],
      [-500, "Image generation"],
      [5000, "Team top-up"],
      [-120, "Text embedding"],
      [-230, "Batch translation"],
      [-400, "Audio transcription"],
      [-250, "Image generation"],
    ] as const;
    for (const [index, [value, note]] of samples.entries()) {
      if (id === "sofia" || (id === "omar" && index > 2)) break;
      await accounts.createEntry(id, {
        key: "00000000-0000-4000-8000-" + String(index).padStart(12, "0"),
        kind: value > 0 ? "GRANT" : "SPEND",
        amount: Math.abs(value),
        note,
      });
    }
  }
}
seed().finally(() => db.$disconnect());
