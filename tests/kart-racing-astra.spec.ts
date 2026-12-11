import { expect, test, type Page } from "@playwright/test";

const game = "/games/kart-racing/gpt-6-3-astra/index.html";

type Kart = {
  speed: number;
  side: number;
  lap: number;
  checkpointCount: number;
  rank: number;
  drift: number;
  drifting: boolean;
  draft: number;
  boost: number;
  stun: number;
  offroad: boolean;
  finished: boolean;
  item: "boost" | "dart" | null;
};

type Race = {
  mode: string;
  raceTime: number;
  racers: Kart[];
  player: Kart;
  contacts: number;
  projectiles: number;
  muted: boolean;
};

// Keep this version's snapshot types local to this spec.
declare const window: {
  __THREE_GAME_TEST_HOOKS__: {
    seed(value: number): void;
    setState(state: "title" | "active-play"): void;
    snapshot(): Race;
    advance(seconds: number): Race;
  };
  __ASTRA_TEST__: {
    start(opponents: number): Race;
    place(id: number, distance: number, side?: number, speed?: number): Race;
    giveItem(item: "boost" | "dart"): void;
    completeLap(valid: boolean): Race;
  };
};

async function advance(page: Page, seconds: number) {
  return page.evaluate(dt => window.__THREE_GAME_TEST_HOOKS__.advance(dt), seconds);
}

test.describe("Sunbeam Kart Rally · GPT 6.3 Astra", {
  tag: ["@spec:kart-racing-astra", "@game:kart-racing/gpt-6-3-astra"],
}, () => {
  // Headless Chromium can spend several seconds per frame in software WebGL.
  test.describe.configure({ timeout: 90_000 });
  test.use({ viewport: { width: 1280, height: 720 } });

  test("normal play hides test controls and starts from the title", async ({ page }) => {
    await page.goto(game);
    await expect(page.locator("#startButton")).toBeVisible();
    expect(await page.evaluate(() => [
      "__THREE_GAME_TEST_HOOKS__", "__THREE_GAME_DIAGNOSTICS__", "__ASTRA_TEST__",
    ].filter(key => key in window))).toEqual([]);
    await page.getByRole("button", { name: "Fewer rivals" }).click();
    await expect(page.locator("#opponents")).toHaveText("4 RIVALS");
    await page.locator("#startButton").click();
    await expect(page.locator("#titleScreen")).toBeHidden();
    await expect(page.locator("#hud")).toBeVisible({ timeout: 15_000 });
    await expect(page.locator("#minimap")).toBeInViewport({ ratio: 0.99 });
  });

  test.describe("fixed-step racing", () => {
    test.beforeEach(async ({ page }) => {
      await page.goto(`${game}?test=1`);
      await page.waitForFunction(() => !!window.__ASTRA_TEST__);
    });

    test("replays seeded races and freezes the race clock when paused", async ({ page }) => {
      const replay = () => page.evaluate(() => {
        const hooks = window.__THREE_GAME_TEST_HOOKS__;
        hooks.seed(123);
        hooks.setState("active-play");
        return hooks.advance(1).racers;
      });
      const racers = await replay();
      expect(racers).toHaveLength(6);
      expect(await replay()).toEqual(racers);
      await page.keyboard.press("Escape");
      await expect(page.locator("#pauseScreen")).toBeVisible();
      const paused = await advance(page, 0);
      expect((await advance(page, 2)).raceTime).toBe(paused.raceTime);
      await page.keyboard.press("p");
      await page.keyboard.press("m");
      const resumed = await advance(page, 0.5);
      expect(resumed.raceTime).toBeCloseTo(paused.raceTime + 0.5);
      expect(resumed.muted).toBe(!paused.muted);
    });

    test("accelerates, steers into a drift and converts charge into turbo on release", async ({ page }) => {
      await page.evaluate(() => window.__ASTRA_TEST__.start(1));
      await page.keyboard.down("ArrowUp");
      const rolling = await advance(page, 1.5);
      expect(rolling.player.speed).toBeGreaterThan(10);
      await page.keyboard.down("ArrowRight");
      await page.keyboard.down("Space");
      const sliding = await advance(page, 0.65);
      expect(sliding.player.side).toBeGreaterThan(rolling.player.side);
      expect(sliding.player.drifting).toBe(true);
      expect(sliding.player.drift).toBeGreaterThan(0);
      await page.keyboard.up("Space");
      await page.keyboard.up("ArrowRight");
      const released = await advance(page, 0.1);
      expect(released.player.boost).toBeGreaterThan(0);
      expect(released.player.drifting).toBe(false);
    });

    test("following a rival builds slipstream charge and braking breaks the tow", async ({ page }) => {
      await page.evaluate(() => {
        const race = window.__ASTRA_TEST__;
        race.start(1);
        race.place(0, 0, 0, 22);
        race.place(1, 8, 0, 22);
      });
      await page.keyboard.down("w");
      const drafting = await advance(page, 0.4);
      expect(drafting.player.draft).toBeGreaterThan(0);
      await page.keyboard.up("w");
      await page.keyboard.down("s");
      const braking = await advance(page, 1.5);
      expect(braking.player.speed).toBeLessThan(drafting.player.speed);
      expect(braking.player.draft).toBeLessThan(drafting.player.draft);
    });

    test("kart contact, grass drag and recovery affect both speed and position", async ({ page }) => {
      await page.evaluate(() => {
        const race = window.__ASTRA_TEST__;
        race.start(1);
        race.place(1, 15, 0, 5);
        race.place(0, 12, 0, 25);
      });
      const hit = await advance(page, 0.15);
      expect(hit.contacts).toBeGreaterThan(0);
      expect(hit.player.speed).toBeLessThan(24);
      await page.evaluate(() => window.__ASTRA_TEST__.place(0, 0, 8.6, 25));
      await page.keyboard.down("w");
      const grass = await advance(page, 0.5);
      expect(grass.player.offroad).toBe(true);
      expect(grass.player.speed).toBeLessThan(23);
      await page.keyboard.press("r");
      const recovered = await advance(page, 0.1);
      expect(recovered.player.offroad).toBe(false);
      expect(Math.abs(recovered.player.side)).toBeLessThan(3);
    });

    test("Sunburst accelerates the driver and Spark Dart hits the kart ahead", async ({ page }) => {
      await page.evaluate(() => {
        const race = window.__ASTRA_TEST__;
        race.start(1);
        race.place(0, 0, 0, 15);
        race.place(1, 30, 0, 15);
        race.giveItem("boost");
      });
      await page.keyboard.press("e");
      const boosted = await advance(page, 0.4);
      expect(boosted.player.item).toBeNull();
      expect(boosted.player.boost).toBeGreaterThan(0);
      expect(boosted.player.speed).toBeGreaterThan(15);
      await page.evaluate(() => {
        const race = window.__ASTRA_TEST__;
        race.start(1);
        race.place(0, 0, 0, 15);
        race.place(1, 10, 0, 15);
        race.giveItem("dart");
      });
      await page.keyboard.press("e");
      expect((await advance(page, 0.02)).projectiles).toBe(1);
      const struck = await advance(page, 0.3);
      expect(struck.player.item).toBeNull();
      expect(struck.projectiles).toBe(0);
      expect(struck.racers[1].stun).toBeGreaterThan(0);
      expect((await advance(page, 1)).racers[1].stun).toBe(0);
    });

    test("AI drives the full circuit and finishes ahead of a stationary player", async ({ page }) => {
      await page.evaluate(() => window.__ASTRA_TEST__.start(5));
      const race = await advance(page, 240);
      expect(race.racers.slice(1).every(kart => kart.finished)).toBe(true);
      expect(race.player.finished).toBe(false);
      expect(race.player.rank).toBe(6);
    });

    test("only ordered laps count toward the podium and a restart clears the result", async ({ page }) => {
      await page.evaluate(() => window.__ASTRA_TEST__.start(5));
      const lap = (valid: boolean) => page.evaluate(ok => window.__ASTRA_TEST__.completeLap(ok), valid);
      expect((await lap(false)).player.lap).toBe(1);
      expect((await lap(true)).player.lap).toBe(2);
      const finalLap = await lap(true);
      expect(finalLap.player.lap).toBe(3);
      expect(finalLap.player.checkpointCount).toBe(0);
      expect(finalLap.player.finished).toBe(false);
      expect((await lap(true)).player.finished).toBe(true);
      await expect(page.locator("#standings .standing")).toHaveCount(6);
      await expect(page.locator("#standings .standing.you")).toBeVisible();
      await page.locator("#againButton").click();
      await expect(page.locator("#resultScreen")).toBeHidden();
      const restarted = await page.evaluate(() => window.__THREE_GAME_TEST_HOOKS__.snapshot());
      expect(restarted.player.lap).toBe(1);
      expect(restarted.player.finished).toBe(false);
    });
  });
});
