import "dotenv/config";
import { NestFactory } from "@nestjs/core";
import { INestApplication } from "@nestjs/common";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import request from "supertest";
import { AppModule } from "../src/app.module";
import { PrismaService } from "../src/prisma/prisma.service";
jest.setTimeout(30000);
const schema = "test_" + randomUUID().replaceAll("-", "");
let app: INestApplication, db: PrismaService, id: string;
beforeAll(async () => {
  const url = new URL(process.env.DATABASE_URL!);
  url.searchParams.set("schema", schema);
  process.env.DATABASE_URL = url.href;
  execFileSync("prisma", ["migrate", "deploy"], { env: { ...process.env } });
  app = await NestFactory.create(AppModule, { logger: false });
  await app.init();
  db = app.get(PrismaService);
});
afterAll(async () => {
  if (db) await db.$executeRawUnsafe('DROP SCHEMA "' + schema + '" CASCADE');
  await app?.close();
});
beforeEach(async () => {
  id = randomUUID();
  await db.account.create({ data: { id, name: "Test" } });
});
const api = () => request(app.getHttpServer());
const path = () => "/api/accounts/" + id;
const write = (
  amount: number,
  kind = "SPEND",
  key: string = randomUUID(),
  note = "",
) =>
  api()
    .post(path() + "/entries")
    .send({ amount, kind, key, note });
const read = async (query = {}) =>
  (await api().get(path()).query(query).expect(200)).body;
test("only ten out of one hundred competing spends can clear", async () => {
  await write(100, "GRANT").expect(200);
  const results = await Promise.all(
    Array.from({ length: 100 }, () => write(10)),
  );
  const statuses = results.map((r) => r.status);
  expect(statuses.filter((s) => s === 200)).toHaveLength(10);
  expect(statuses.filter((s) => s === 422)).toHaveLength(90);
  expect(await read()).toMatchObject({
    balance: 0,
    verified: true,
    spent: 100,
  });
});
test("concurrent duplicates all return one original receipt", async () => {
  await write(100, "GRANT");
  const key = randomUUID();
  const results = await Promise.all(
    Array.from({ length: 50 }, () => write(30, "SPEND", key).expect(200)),
  );
  for (const r of results) expect(r.body).toEqual(results[0].body);
  await write(31, "SPEND", key).expect(409);
  await write(30, "GRANT", key).expect(409);
  await write(30, "SPEND", key, "changed").expect(409);
  expect(await read()).toMatchObject({
    balance: 70,
    spent: 30,
    verified: true,
  });
});
test("a decline stays declined after a top-up", async () => {
  const key = randomUUID();
  const first = await write(10, "SPEND", key).expect(422);
  await write(10, "GRANT");
  expect((await write(10, "SPEND", key).expect(422)).body).toEqual(first.body);
  expect((await read()).entries).toHaveLength(1);
  await write(10).expect(200);
});
test.each([0, -1, 1.5, 1e9 + 1])("reject amount %s", async (n) => {
  await write(n).expect(400);
});
test("cap and grant replay", async () => {
  const key = randomUUID();
  await write(1e9, "GRANT", key).expect(200);
  await write(1e9, "GRANT", key).expect(200);
  await write(1, "GRANT").expect(422);
  expect((await read()).balance).toBe(1e9);
});
test("a failed insert rolls back the account update", async () => {
  await db.$executeRaw`ALTER TABLE "Entry" ADD CONSTRAINT simulate_failure CHECK (note <> 'break')`;
  await write(5, "GRANT", randomUUID(), "break").expect(500);
  expect(await read()).toMatchObject({ balance: 0, entries: [] });
});
test("detect drift without rewriting history", async () => {
  await db.account.update({ where: { id }, data: { balance: 10 } });
  expect((await read()).verified).toBe(false);
});
test("cursor and filter only affect rows", async () => {
  await write(10, "GRANT");
  for (let i = 0; i < 9; i++) await write(1);
  const page = await read({ kind: "SPEND" });
  const last = await read({ kind: "SPEND", before: page.next });
  expect(last).toMatchObject({
    next: null,
    granted: 10,
    spent: 9,
    verified: true,
  });
  expect(last.entries).toHaveLength(1);
  expect(last.entries[0].id).toBeLessThan(page.next);
});

test("two Nest instances with separate connection pools share a single receipt", async () => {
  const other = await NestFactory.create(AppModule, { logger: false });
  try {
    await other.init();
    await write(100, "GRANT").expect(200);
    const key = randomUUID();
    const [first, duplicate] = await Promise.all([
      write(80, "SPEND", key).expect(200),
      request(other.getHttpServer())
        .post(path() + "/entries")
        .send({ key, kind: "SPEND", amount: 80 })
        .expect(200),
    ]);
    expect(duplicate.body).toEqual(first.body);
    expect(await read()).toMatchObject({
      balance: 20,
      spent: 80,
      verified: true,
    });
  } finally {
    await other.close();
  }
});

test("a busy account does not fail reads of another account", async () => {
  await write(100, "GRANT").expect(200);
  const quiet = await db.account.create({
    data: { id: randomUUID(), name: "Quiet" },
  });
  let locked!: () => void;
  const ready = new Promise<void>((resolve) => (locked = resolve));
  // Hold the row past Prisma's default two-second wait for a connection.
  const holder = db.$transaction(
    async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Account" WHERE id=${id} FOR UPDATE`;
      locked();
      await new Promise((resolve) => setTimeout(resolve, 3000));
    },
    { timeout: 10_000 },
  );
  await ready;
  // Enough blocked writers to use every connection in the pool.
  const writes = Array.from({ length: 60 }, () => write(1).then((r) => r));
  await new Promise((resolve) => setTimeout(resolve, 500));
  const response = await api().get("/api/accounts/" + quiet.id);
  await holder;
  const results = await Promise.all(writes);
  expect(response.status).toBe(200);
  expect(results.every((r) => r.status === 200)).toBe(true);
});

test("a key is scoped to one account and replays its historical balance", async () => {
  const key = randomUUID();
  const original = await write(50, "GRANT", key).expect(200);
  await write(15).expect(200);
  const retry = await write(50, "GRANT", key).expect(200);
  expect(retry.body).toEqual(original.body);
  expect(retry.body.balanceAfter).toBe(50);
  expect((await read()).balance).toBe(35);
  const second = await db.account.create({
    data: { id: randomUUID(), name: "Second" },
  });
  await api()
    .post("/api/accounts/" + second.id + "/entries")
    .send({ key, kind: "GRANT", amount: 10 })
    .expect(200);
  expect((await read()).balance).toBe(35);
});

test("invalid commands and unknown accounts never post an entry", async () => {
  const message = async (r: request.Test) => (await r.expect(400)).body.message;
  expect(await message(write(1, "GRANT", "invalid"))).toContain("UUID");
  expect(await message(write(1, "REFUND"))).toContain("GRANT or SPEND");
  expect(await message(write(1.5))).toContain("whole number");
  expect(
    await message(write(1, "GRANT", randomUUID(), "x".repeat(101))),
  ).toContain("100 characters");
  await api()
    .post("/api/accounts/missing/entries")
    .send({ key: randomUUID(), kind: "GRANT", amount: 1 })
    .expect(404);
  await api().get(path()).query({ kind: "REFUND" }).expect(400);
  expect(await db.entry.count({ where: { accountId: id } })).toBe(0);
});

test("open tabs hear about their own account, and shutdown closes them", async () => {
  const other = await NestFactory.create(AppModule, { logger: false });
  await other.listen(0, "127.0.0.1");
  const base = (await other.getUrl()) + "/api/accounts/";
  const quiet = await db.account.create({
    data: { id: randomUUID(), name: "Quiet" },
  });
  const listen = async (account: string) => {
    const response = await fetch(base + account + "/events");
    expect(response.headers.get("content-type")).toContain("text/event-stream");
    return response.text();
  };
  const post = (kind: string, amount: number) =>
    request(other.getHttpServer())
      .post(path() + "/entries")
      .send({ key: randomUUID(), kind, amount });
  const streams = Promise.all([listen(id), listen(quiet.id)]);
  await new Promise((resolve) => setTimeout(resolve, 300));
  await post("SPEND", 5).expect(422);
  await post("GRANT", 5).expect(200);
  await new Promise((resolve) => setTimeout(resolve, 500));
  // Closing ends both streams, so their full text can be read.
  await other.close();
  const [mine, theirs] = await streams;
  expect(mine.match(/data: changed/g)).toHaveLength(1);
  expect(theirs).not.toContain("changed");
});
