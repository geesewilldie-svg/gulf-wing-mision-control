import { checkCommand } from "./bridge.mjs";
// Page text is untrusted evidence; only the signed structured command is executed.
export async function executeBrowserCommand(
  page,
  c,
  assertCurrent,
  validateURL,
) {
  checkCommand(c);
  assertCurrent();
  await validateURL(c.url);
  if (c.type === "navigate") {
    await page.goto(c.url, { waitUntil: "domcontentloaded", timeout: 15000 });
    assertCurrent();
    return;
  }
  if (page.url() !== c.url)
    throw Error("Browser page changed; review a new command.");
  const body = await page.locator("body").innerText({ timeout: 3000 });
  if (
    /captcha|two.factor|one.time (?:code|password)|verify your identity|payment method/i.test(
      body,
    )
  )
    throw Error("Personal security challenge requires the owner.");
  assertCurrent();
  if (c.type === "click") {
    const link = page.getByRole("link", { name: c.label, exact: true });
    const href = await link.getAttribute("href");
    if (!href) throw Error("Link target is missing.");
    const target = new URL(href, page.url()).href;
    checkCommand({ ...c, url: target });
    await validateURL(target);
    assertCurrent();
    await link.click({ timeout: 3000, noWaitAfter: true });
  }
  if (c.type === "fill") {
    const field = page.getByRole("textbox", { name: c.label, exact: true });
    if (
      (await field.getAttribute("type")) === "password" ||
      /password|one-time-code|cc-/i.test(
        (await field.getAttribute("autocomplete")) || "",
      )
    )
      throw Error("Protected field requires personal entry.");
    await field.fill(c.value, { timeout: 3000 });
  }
  if (c.type === "press") await page.keyboard.press(c.value);
  assertCurrent();
}
