import "dotenv/config";
import { NestFactory } from "@nestjs/core";
import { static as serve } from "express";
import { resolve } from "node:path";
import { AppModule } from "./app.module";
async function start() {
  const app = await NestFactory.create(AppModule);
  app.enableShutdownHooks();
  if (process.env.NODE_ENV === "production")
    app.use(serve(resolve(__dirname, "../../web/dist")));
  await app.listen(
    Number(process.env.PORT || 3185),
    process.env.HOST || "127.0.0.1",
  );
}
void start();
