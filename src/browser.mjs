import { chromium } from "playwright";

async function cloudBrowser(key) {
  const request = async (method, path, body) => {
    const response = await fetch("https://api.notte.cc" + path, {
      method, redirect: "error", signal: AbortSignal.timeout(15000),
      headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
      body: body && JSON.stringify(body),
    });
    if (!response.ok) throw new Error("Cloud browser unavailable.");
    return response;
  };
  const response = await request("POST", "/sessions/start", {
    idle_timeout_minutes: 15, max_duration_minutes: 20,
  });
  const { session_id, cdp_url } = await response.json();
  if (!session_id) throw new Error("No cloud session.");
  let browser;
  const release = async () => {
    await browser?.close().catch(() => {});
    await request("DELETE", `/sessions/${encodeURIComponent(session_id)}/stop`).catch(() => {});
  };
  try {
    const endpoint = new URL(cdp_url);
    if (endpoint.protocol !== "wss:" || !/(^|\.)notte\.cc$/i.test(endpoint.hostname)) {
      throw new Error("Unexpected browser endpoint.");
    }
    browser = await chromium.connectOverCDP(endpoint.href, { timeout: 15000 });
    return { browser, release };
  } catch (error) {
    await release();
    throw error;
  }
}

async function localBrowser() {
  const browser = await chromium.launch({
    channel: process.env.BROWSER_CHANNEL || undefined, chromiumSandbox: true,
  });
  return { browser, release: () => browser.close() };
}

// Probe a fresh page before selecting a backend. Never retry a task on disconnect.
export async function openBrowser({ key, cloud = cloudBrowser, local = localBrowser } = {}) {
  if (key?.trim()) {
    let remote;
    try {
      remote = await cloud(key);
      const probe = await remote.browser.newPage();
      await probe.close();
      return { ...remote, backend: "notte" };
    } catch {
      await remote?.release().catch(() => {});
    }
  }
  return { ...await local(), backend: "local", fallback: Boolean(key?.trim()) };
}
