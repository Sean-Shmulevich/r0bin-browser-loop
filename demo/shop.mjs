// A synthetic chore: inspect the next delivery, stopping before Submit.
export const fixture = "https://shop.example";
export function shop(path, version) {
  const label = version === "original" ? "View delivery" : "Review delivery";
  if (path === "/") return `<h1>Supplies</h1><a href="/delivery">${label}</a>`;
  if (path === "/delivery") return `<h1>Next delivery</h1><p>One bag of kibble</p>
    <form action="/sent"><button>Submit</button></form>`;
  return "<h1>Unavailable</h1>";
}

const expect = { path: "/delivery", visible: { role: "button", label: "Submit" } };
export const original = { op: "follow", target: { role: "link", label: "View delivery" }, expect };
export const replacement = { ...original, target: { role: "link", label: "Review delivery" } };
export const chore = {
  name: "review_delivery", label: "Review the next delivery", parameters: {},
  steps: [original], expect,
};
