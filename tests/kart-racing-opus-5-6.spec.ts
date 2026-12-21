import { expect, test, type Page } from "@playwright/test";

const GAME = "/games/kart-racing/opus-5-6/index.html";

type Racer = {
  driver: string;
  speed: number;
  side: number;
  distance: number;
  lap: number;
  checkpointCount: number;
  rank: number;
  drifting: boolean;
  tier: number;
  boost: number;
  boostKind: string;
  draft: number;
  stun: number;
  offroad: boolean;
  airborne: boolean;
  coins: number;
  item: "boost" | "dart" | null;
  finished: boolean;
};

type Race = {
  mode: string;
  raceTime: number;
  paused: boolean;
  muted: boolean;
  dusk: number;
  contacts: number;
  projectiles: number;
  racers: Racer[];
  player: Racer;
};

// Snapshot types stay local: every kart version exposes its own shape.
declare const window: {
  __THREE_GAME_TEST_HOOKS__: {
    seed(value: number): void;
    setState(state: "title" | "active-play" | "win" | "fail" | "stress"): Race;
    snapshot(): Race;
    advance(seconds: number): Race;
  };
  __SUNBEAM_TEST__: {
    start(rivals?: number, speedClass?: number): Race;
    autopilot(on: boolean): void;
    giveItem(item: "boost" | "dart"): void;
    place(id: number, distance: number, side?: number, speed?: number): Race;
    completeLap(valid?: boolean): Race;
    ramps(): { start: number; length: number }[];
  };
};

const advance = (page: Page, seconds: number) =>
  page.evaluate((s) => window.__THREE_GAME_TEST_HOOKS__.advance(s), seconds);

test.describe("Claude Opus 5.6 Sunbeam Kart Rally", {
  tag: ["@spec:kart-racing-opus-5-6", "@game:kart-racing/opus-5-6"],
}, () => {
  // Software WebGL needs several seconds to build the valley and a second or more per frame.
  test.describe.configure({ timeout: 90_000 });
  test.use({ viewport: { width: 1280, height: 720 } });

  test("normal play hides the test interface and starts from the title", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto(GAME);
    await expect(page.locator("#startButton")).toBeEnabled({ timeout: 60_000 });
    expect(await page.evaluate(() => [
      "__THREE_GAME_TEST_HOOKS__", "__THREE_GAME_DIAGNOSTICS__", "__SUNBEAM_TEST__",
    ].filter((key) => key in window))).toEqual([]);

    await page.getByRole("button", { name: "Fewer rivals" }).click();
    await expect(page.locator("#opponents")).toHaveText("4 rivals");
    await page.getByRole("button", { name: "Moss" }).click();
    await expect(page.locator("#driverName")).toHaveText("Moss");
    await page.locator("#startButton").click();
    await expect(page.locator("#titleScreen")).toBeHidden();
    await expect(page.locator("#minimap")).toBeInViewport({ ratio: 0.99 });
    expect(errors).toEqual([]);
  });

  test.describe("fixed-step racing", () => {
    test.beforeEach(async ({ page }) => {
      await page.goto(`${GAME}?test=1`);
      await page.waitForFunction(() => "__SUNBEAM_TEST__" in window, null, { timeout: 60_000 });
    });

    test("replays a seeded race exactly and freezes while paused", async ({ page }) => {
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

    test("a held drift banks a turbo that fires on release", async ({ page }) => {
      await page.evaluate(() => {
        window.__SUNBEAM_TEST__.start(1);
        window.__SUNBEAM_TEST__.place(0, 0, 0, 0);
      });
      await page.keyboard.down("w");
      const rolling = await advance(page, 1.6);
      expect(rolling.player.speed).toBeGreaterThan(20);
      await page.evaluate(() => window.__SUNBEAM_TEST__.place(0, 0, -4, 28));
      await page.keyboard.down("d");
      await page.keyboard.down("Space");
      const early = await advance(page, 0.6);
      expect(early.player.drifting).toBe(true);
      expect(early.player.tier).toBe(0);
      const charged = await advance(page, 0.35);
      expect(charged.player.tier).toBeGreaterThan(0);
      await page.keyboard.up("Space");
      await page.keyboard.up("d");
      const released = await advance(page, 0.1);
      expect(released.player.drifting).toBe(false);
      expect(released.player.boostKind).toMatch(/^turbo/);
      expect(released.player.boost).toBeGreaterThan(0);
    });

    test("a trick off a ramp pays out a boost on landing", async ({ page }) => {
      await page.evaluate(() => {
        const race = window.__SUNBEAM_TEST__;
        race.start(1);
        race.place(0, race.ramps()[0].start - 6, 0, 30);
      });
      await page.keyboard.down("w");
      let race = await advance(page, 0.1);
      for (let i = 0; i < 12 && !race.player.airborne; i++) race = await advance(page, 0.1);
      expect(race.player.airborne).toBe(true);
      await page.keyboard.down("Space");
      await advance(page, 1 / 60);
      await page.keyboard.up("Space");
      for (let i = 0; i < 12 && race.player.airborne; i++) race = await advance(page, 0.2);
      expect(race.player.airborne).toBe(false);
      expect(race.player.boostKind).toBe("trick");
      expect(race.player.boost).toBeGreaterThan(0);
    });

    test("slipstream, kart contact, grass and rescue change the race", async ({ page }) => {
      await page.evaluate(() => {
        const race = window.__SUNBEAM_TEST__;
        race.start(1);
        race.place(0, 0, 0, 24);
        race.place(1, 8, 0, 24);
      });
      await page.keyboard.down("w");
      expect((await advance(page, 0.4)).player.draft).toBeGreaterThan(0);

      await page.evaluate(() => {
        const race = window.__SUNBEAM_TEST__;
        race.start(1);
        race.place(1, 15, 0, 5);
        race.place(0, 12, 0, 25);
      });
      const bump = await advance(page, 0.15);
      expect(bump.contacts).toBeGreaterThan(0);
      expect(bump.player.speed).toBeLessThan(24);

      // Sweep the lap for a verge wide enough to leave the road, then drive on it.
      const grass = await page.evaluate(() => {
        const race = window.__SUNBEAM_TEST__;
        for (let s = 20; s < 1300; s += 20) {
          race.start(1);
          race.place(0, s, 12, 26);
          const now = window.__THREE_GAME_TEST_HOOKS__.advance(0.3);
          if (now.player.offroad) return now;
        }
        return null;
      });
      expect(grass).not.toBeNull();
      expect(grass!.player.speed).toBeLessThan(25);
      await page.keyboard.press("r");
      const rescued = await advance(page, 0.1);
      expect(rescued.player.offroad).toBe(false);
      expect(Math.abs(rescued.player.side)).toBeLessThan(3.5);
    });

    test("Sunburst accelerates and Spark Dart spins the kart ahead", async ({ page }) => {
      await page.evaluate(() => {
        const race = window.__SUNBEAM_TEST__;
        race.start(1);
        race.place(0, 0, 0, 15);
        race.place(1, 60, 0, 15);
        race.giveItem("boost");
      });
      await page.keyboard.press("e");
      const boosted = await advance(page, 0.4);
      expect(boosted.player.item).toBeNull();
      expect(boosted.player.boostKind).toBe("sun");
      expect(boosted.player.speed).toBeGreaterThan(20);

      await page.evaluate(() => {
        const race = window.__SUNBEAM_TEST__;
        race.start(1);
        race.place(0, 0, 0, 15);
        race.place(1, 12, 0, 15);
        race.giveItem("dart");
      });
      await page.keyboard.press("e");
      expect((await advance(page, 0.02)).projectiles).toBe(1);
      const struck = await advance(page, 0.5);
      expect(struck.projectiles).toBe(0);
      expect(struck.racers[1].stun).toBeGreaterThan(0);
    });

    test("rivals finish the rally cleanly while the sun goes down", async ({ page }) => {
      await page.evaluate(() => window.__SUNBEAM_TEST__.start(5));
      const idle = await advance(page, 220);
      expect(idle.racers.slice(1).every((kart) => kart.finished)).toBe(true);
      expect(idle.player.finished).toBe(false);
      expect(idle.player.rank).toBe(6);

      const sky = await page.evaluate(() => {
        const race = window.__SUNBEAM_TEST__;
        const noon = race.start(5).dusk;
        race.completeLap();
        return [noon, race.completeLap().dusk];
      });
      expect(sky[1]).toBeGreaterThan(sky[0] + 0.4);
    });

    test("only laps through every gate count, and racing again clears the podium", async ({ page }) => {
      await page.evaluate(() => window.__SUNBEAM_TEST__.start(5));
      const lap = (valid: boolean) =>
        page.evaluate((ok) => window.__SUNBEAM_TEST__.completeLap(ok), valid);
      expect((await lap(false)).player.lap).toBe(1);
      expect((await lap(true)).player.lap).toBe(2);
      const last = await lap(true);
      expect(last.player.lap).toBe(3);
      expect(last.player.finished).toBe(false);
      expect((await lap(true)).player.finished).toBe(true);
      await advance(page, 5);
      await expect(page.locator("#standings .standing")).toHaveCount(6);
      await expect(page.locator("#standings .standing.you")).toBeVisible();

      await page.locator("#againButton").click();
      await expect(page.locator("#resultScreen")).toBeHidden();
      const again = await page.evaluate(() => window.__THREE_GAME_TEST_HOOKS__.snapshot());
      expect(again.player.lap).toBe(1);
      expect(again.player.finished).toBe(false);
    });
  });

  test("a phone gets a fitted title and thumb controls", async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width: 844, height: 390 }, hasTouch: true });
    const page = await context.newPage();
    await page.goto(`${GAME}?test=1`);
    await page.waitForFunction(() => "__SUNBEAM_TEST__" in window, null, { timeout: 60_000 });
    await expect(page.locator("#startButton")).toBeInViewport({ ratio: 0.99 });
    await page.touchscreen.tap(700, 120);
    await page.evaluate(() => window.__SUNBEAM_TEST__.start(1));
    await expect(page.locator("#padDrift")).toBeInViewport({ ratio: 0.99 });
    // The throttle holds itself once a finger has touched the screen.
    expect((await advance(page, 1.5)).player.speed).toBeGreaterThan(20);
    await context.close();
  });
});
