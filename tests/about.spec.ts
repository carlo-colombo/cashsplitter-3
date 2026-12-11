import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

const BLOG_URL = "https://blog.litapp.ovh";

test("opens About from the menu with the copyright, blog link, and licenses", async ({
  page,
}) => {
  await page.goto("./");
  await page.getByRole("button", { name: "Menu" }).click();
  await page
    .getByRole("navigation", { name: "App menu" })
    .getByRole("button", { name: "About" })
    .click();

  await expect(page.getByRole("heading", { name: "About" })).toBeFocused();
  await expect(page).toHaveURL(/#\/about$/);

  const main = page.getByRole("main");
  await expect(main.getByText(/© \d{4} Carlo Colombo/)).toBeVisible();
  const blogLink = main.getByRole("link", { name: "blog.litapp.ovh" });
  await expect(blogLink).toHaveAttribute("href", BLOG_URL);
  await expect(blogLink).toHaveAttribute("rel", "noopener noreferrer");

  await expect(
    main.getByText("CashSplitter · MIT", { exact: true }),
  ).toBeVisible();
  await expect(main.getByText("Preact · MIT", { exact: true })).toBeVisible();
  await expect(
    main.getByText("DiceBear styles (Skyline, Critters artwork) · CC0 1.0", {
      exact: true,
    }),
  ).toBeVisible();
  await expect(
    main.getByText("TypeScript · Apache-2.0", { exact: true }),
  ).toBeVisible();
  await expect(
    main.getByText("Biome · MIT OR Apache-2.0", { exact: true }),
  ).toBeVisible();

  const accessibility = await new AxeBuilder({ page }).analyze();
  expect(accessibility.violations).toEqual([]);
});

test("shows the copyright and blog link in the home footer", async ({
  page,
}) => {
  await page.goto("./");

  const footer = page.getByRole("contentinfo");
  await expect(footer.getByText(/© \d{4} Carlo Colombo/)).toBeVisible();
  const blogLink = footer.getByRole("link", { name: "blog.litapp.ovh" });
  await expect(blogLink).toHaveAttribute("href", BLOG_URL);
  await expect(blogLink).toHaveAttribute("rel", "noopener noreferrer");
});
