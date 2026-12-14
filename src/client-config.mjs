import { fileURLToPath } from "node:url";

// Generate machine-specific paths only on the user's machine.
const path = name => fileURLToPath(new URL(name, import.meta.url));
console.log(JSON.stringify({
  mcpServers: {
    "r0bin-browser-loop": {
      command: process.execPath,
      args: [path("./server.mjs")],
      env: { BROWSER_BACKEND: "local" },
    },
  },
}, null, 2));
