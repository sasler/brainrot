import { expect, test } from "@playwright/test";
import { getGames, getModelReviews } from "../src/lib/games";
import {
  MODEL_CATALOG,
  compareModels,
  isKnownModelId,
} from "../src/lib/modelCatalog";

test.describe("Model identity system", {
  tag: ["@spec:model-identity", "@area:site"],
}, () => {
  test("catalog covers every model and uses unique public names", () => {
    const entries = Object.values(MODEL_CATALOG);
    expect(new Set(entries.map((entry) => entry.displayName)).size).toBe(entries.length);

    const modelIds = new Set([
      ...getGames().flatMap((game) => game.versions.map((version) => version.modelId)),
      ...getModelReviews().map((entry) => entry.modelId),
    ]);

    for (const modelId of modelIds) expect(isKnownModelId(modelId)).toBe(true);
    expect(isKnownModelId("toString")).toBe(false);
    expect(isKnownModelId("constructor")).toBe(false);
  });

  test("normalized game and review models are alphabetized", () => {
    for (const game of getGames()) {
      expect(game.versions).toEqual([...game.versions].sort(compareModels));
    }
    expect(getModelReviews()).toEqual([...getModelReviews()].sort(compareModels));
  });

  test("cards expose the catalog names, families, and colors", async ({ page }) => {
    await page.goto("/games/tile-matching");

    const cards = page.locator('[data-model-id][data-model-color]');
    await expect(cards).toHaveCount(11);
    await expect(cards.locator("h3")).toHaveText([
      "Claude Opus 4.6",
      "Claude Opus 5",
      "Claude Opus 5.6",
      "Claude Sonnet 4.6",
      "Microsoft MAI Code 2",
      "OpenAI GPT 5.4",
      "OpenAI GPT 5.4 Mini",
      "OpenAI GPT 5.5",
      "OpenAI GPT 5.6 Sol",
      "OpenAI GPT 5.6 Luna",
      "OpenAI GPT 6.3 Astra",
    ]);

    await expect(page.locator('[data-model-id="gpt-5-4"]')).toHaveAttribute(
      "data-model-color",
      "#10A37F",
    );
    await expect(page.locator('[data-model-id="gpt-5-6-sol"]')).toContainText(
      "OpenAI GPT",
    );
    await expect(page.locator('[data-model-id="mai-code-2"]')).toHaveAttribute(
      "data-model-color",
      "#4C88FF",
    );
    await expect(page.getByText("MODEL ENTRY", { exact: true })).toHaveCount(0);
  });

  test("Copilot Fusion Standard has a model profile and Space Invaders card", async ({ page }) => {
    await page.goto("/models/copilot-fusion-standard");
    await expect(page.getByRole("heading", { name: "Copilot Fusion Standard" })).toBeVisible();
    await expect(page.locator('[data-game-id="space-invaders"]')).toBeVisible();

    await page.goto("/games/space-invaders");
    const versionCard = page.locator('[data-model-id="copilot-fusion-standard"]');
    await expect(versionCard).toContainText("Copilot Fusion Standard");
    await expect(versionCard).toHaveAttribute("data-model-color", "#8B7CFF");
  });

  for (const [modelId, name, color] of [
    ["opus-5-6", "Claude Opus 5.6", "#FF8A4C"],
    ["gemini-neon-4", "Google Gemini Neon 4", "#00C2FF"],
    ["gpt-6-3-astra", "OpenAI GPT 6.3 Astra", "#60F5BC"],
  ]) {
    test(`${name} has a model profile and Sunbeam Kart Rally card`, async ({ page }) => {
      await page.goto(`/models/${modelId}`);
      await expect(page.getByRole("heading", { name })).toBeVisible();
      await expect(page.locator('[data-game-id="kart-racing"]')).toBeVisible();

      await page.goto("/games/kart-racing");
      const versionCard = page.locator(`[data-model-id="${modelId}"]`);
      await expect(versionCard).toContainText(name);
      await expect(versionCard).toHaveAttribute("data-model-color", color);
    });
  }

  for (const viewport of [
    { name: "mobile", width: 320, height: 480 },
    { name: "desktop", width: 1280, height: 800 },
  ]) {
    test(`long model names fit the ${viewport.name} layout`, async ({ page }) => {
      await page.setViewportSize(viewport);
      await page.goto("/games/coastal-rush-86");
      await expect(
        page.getByRole("heading", { name: "Microsoft MAI-Code-1-Flash" }),
      ).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
        viewport.width,
      );
    });
  }

  test("model cards retain a visible keyboard focus treatment", async ({ page }) => {
    await page.goto("/games/tile-matching");
    const firstCard = page.locator('[data-model-id][data-model-color]').first();
    await firstCard.focus();
    await expect(firstCard).toBeFocused();
    expect(await firstCard.evaluate((element) => getComputedStyle(element).outlineStyle)).not.toBe(
      "none",
    );
  });
});
