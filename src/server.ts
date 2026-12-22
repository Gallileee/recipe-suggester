import "dotenv/config";
import { parseArgs } from "node:util";
import { createApp, isLoopbackHost } from "./app.js";
import { DEMO_NOTICE } from "./providers/demo.js";

function readSetting(name: string, fallback: number, min: number, max: number): number {
  const value = Number(process.env[name] || fallback);
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new Error(`${name} must be a whole number from ${min} to ${max}, got "${process.env[name]}".`);
  }
  return value;
}

function start(): void {
  const { values } = parseArgs({ options: { demo: { type: "boolean" } } });
  if (values.demo) process.env.PROVIDER = "demo";

  const port = readSetting("PORT", 3000, 0, 65_535);
  // Reachable from this computer only, unless the owner decides otherwise.
  const host = process.env.HOST || "127.0.0.1";
  const loopbackOnly = isLoopbackHost(host);

  const server = createApp({
    loopbackOnly,
    maxRequestsPerMinute: readSetting("MAX_REQUESTS_PER_MINUTE", 10, 1, 10_000),
  });
  server.on("error", (err: NodeJS.ErrnoException) => {
    console.error(err.code === "EADDRINUSE" ? `Error: port ${port} is already in use. Set PORT to another one.` : err);
    process.exitCode = 1;
  });
  server.listen(port, host, () => {
    console.log(`Recipe suggester running at http://${loopbackOnly ? "localhost" : host}:${port}`);
    if (process.env.PROVIDER?.trim().toLowerCase() === "demo") console.log(`DEMO MODE: ${DEMO_NOTICE}`);
    if (!loopbackOnly) console.warn("Warning: others can reach this server and spend your API quota.");
  });
}

try {
  start();
} catch (err) {
  console.error(`Error: ${(err as Error).message}`);
  process.exitCode = 1;
}
