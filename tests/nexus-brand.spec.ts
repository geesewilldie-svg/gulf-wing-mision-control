import { test, expect } from "@playwright/test";

test("Mission Control shows the approved banner and silver N install icons", async ({
  page,
  request,
  isMobile,
}) => {
  if (isMobile) await page.setViewportSize({ width: 320, height: 720 });
  for (const path of ["/", "/nexus"]) {
    await page.goto(path);
    const banner = page.getByRole("img", {
      name: "Nexus Mission Control above Earth, with Mission Control, Service Pro, Automotive and Sports",
    });
    await expect(banner).toBeVisible();
    await expect(banner).toHaveAttribute("src", /nexus-mission-control\.webp/);
    await expect
      .poll(() => banner.evaluate((img: HTMLImageElement) => img.naturalWidth))
      .toBeGreaterThan(0);
    await expect(page.locator('link[rel="icon"]')).toHaveAttribute(
      "href",
      "/icons/nexus-48.png",
    );
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      await page.evaluate(() => innerWidth + 1),
    );
  }

  const manifest = await (await request.get("/manifest.webmanifest")).json();
  expect(manifest.theme_color).toBe("#050a1d");
  expect(manifest.icons.map(({ src }: { src: string }) => src)).toEqual([
    "/icons/nexus-192.png?v=orbit",
    "/icons/nexus-512.png?v=orbit",
  ]);
  for (const { src } of manifest.icons) {
    const icon = await request.get(src);
    expect(icon.ok()).toBe(true);
    expect(icon.headers()["content-type"]).toBe("image/png");
  }
});
