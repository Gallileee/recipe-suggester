import type { AddressInfo } from "node:net";
import { expect, test as base } from "@playwright/test";
import { createApp, type AppOptions } from "../../app.js";
import type { Provider } from "../../providers/types.js";
import { fakeProvider } from "../helpers.js";

type Open = (generate: Provider["generate"], options?: AppOptions) => Promise<void>;

/** `open` starts the app with a fake provider and shows it. Requests to any other address fail the test. */
export const test = base.extend<{ open: Open }>({
  open: async ({ page }, use) => {
    const servers: ReturnType<typeof createApp>[] = [];
    const strangers: string[] = [];
    const errors: string[] = [];
    page.on("pageerror", (err) => errors.push(err.message));
    await use(async (generate, options) => {
      const server = createApp({ getProvider: () => fakeProvider(generate), log: () => {}, ...options });
      servers.push(server);
      await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
      const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
      await page.route("**/*", (route) => {
        if (route.request().url().startsWith(`${origin}/`)) return route.continue();
        strangers.push(route.request().url());
        return route.abort();
      });
      await page.goto(origin);
    });
    for (const server of servers) {
      server.closeAllConnections?.();
      server.close();
    }
    expect(strangers, "requests that left the test server").toEqual([]);
    expect(errors, "errors in the page").toEqual([]);
  },
});

export { expect };
