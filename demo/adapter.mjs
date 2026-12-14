// Small subset of the chore bench interface. Bind one connected MCP client
// before the task starts. The server owns Notte selection and local fallback.
export async function bindBrowser(client) {
  const { tools } = await client.listTools();
  const names = new Map(tools
    .filter(tool => tool.name.startsWith("browser_"))
    .map(tool => [`browser__${tool.name.slice("browser_".length)}`, tool]));
  for (const required of ["browser__open", "browser__live", "browser__action_run"]) {
    if (!names.has(required)) throw new Error("Missing browser loop tools.");
  }
  async function call(name, args = {}) {
    const tool = names.get(name);
    if (!tool) throw new Error("Unknown browser tool.");
    const result = await client.callTool({ name: tool.name, arguments: args });
    if (result.isError) throw new Error(result.content[0]?.text || `${name} failed.`);
    return JSON.parse(result.content[0].text);
  }
  const { backend } = await call("browser__open");
  await call("browser__live");
  return {
    browser_backend: backend,
    tools: [...names].map(([name, tool]) => ({ ...tool, name })),
    call,
  };
}
