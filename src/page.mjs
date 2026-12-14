import { fixture, shop } from "../demo/shop.mjs";

export function siteOrigin(value = fixture) {
  const url = new URL(value);
  if (url.protocol !== "https:" || url.origin !== value) throw new Error("Set an exact HTTPS origin.");
  return url.origin;
}

export async function openPage(browser, site, version, path = "/") {
  const context = await browser.newContext({ acceptDownloads: false, serviceWorkers: "block" });
  try {
    await context.routeWebSocket("**/*", socket => socket.close());
    await context.route("**/*", route => {
      const request = route.request();
      const url = new URL(request.url());
      if (url.origin !== site || request.method() !== "GET") return route.abort();
      if (site === fixture) {
        return route.fulfill({ contentType: "text/html", body: shop(url.pathname, version) });
      }
      return route.continue();
    });
    const page = await context.newPage();
    page.setDefaultTimeout(4000);
    await page.goto(new URL(path, site).href);
    const view = new View(page, site, version);
    view.path();
    return view;
  } catch (error) {
    await context.close().catch(() => {});
    throw error;
  }
}

export class View {
  constructor(page, site, version) {
    Object.assign(this, { page, site, version });
  }

  close() { return this.page.context().close(); }

  path() {
    const url = new URL(this.page.url());
    if (url.origin !== this.site) throw new Error("Page left its origin.");
    return url.pathname;
  }

  async snapshot() {
    return { path: this.path(), untrusted: (await this.page.locator("body").ariaSnapshot()).slice(0, 3000) };
  }

  locate({ role, label, context }) {
    const scope = context ? this.page.getByRole("region", { name: context, exact: true }) : this.page;
    return scope.getByRole(role, { name: label, exact: true }).filter({ visible: true });
  }

  async matches({ path, visible }) {
    const current = this.path();
    return (!path || path === current) && (!visible || await this.locate(visible).count() === 1);
  }

  // Only a missing or ambiguous target is repairable. After dispatch, uncertainty
  // must end the run, even when the browser reports a timeout.
  async perform(step, parameters) {
    this.path();
    if (step.op === "navigate") {
      await this.page.goto(new URL(step.path, this.site).href);
      return true;
    }
    const item = this.locate(step.target);
    if (await item.count() !== 1) return false;
    if (this.site === fixture && step.target.role !== "link") {
      throw new Error("Fixture stops before Submit.");
    }
    switch (step.op) {
      case "follow": {
        const href = await item.getAttribute("href");
        if (!href) throw new Error("Missing link.");
        const url = new URL(href, this.page.url());
        if (url.origin !== this.site || url.username || url.password) throw new Error("Unexpected link.");
        await this.page.goto(url.href);
        break;
      }
      case "click": await item.click(); break;
      case "fill": await item.fill(String(parameters[step.parameter])); break;
      case "select": await item.selectOption(String(parameters[step.parameter])); break;
      case "press": await item.press(step.key); break;
      default: throw new Error("Unknown operation.");
    }
    return true;
  }
}
