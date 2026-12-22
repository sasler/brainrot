import { expect, test, type Page } from "@playwright/test";

const GAME = "/games/whitewater/opus-5-6/index.html";

type Ride = {
  mode: "title" | "play" | "fail" | "finale" | "done";
  paused: boolean;
  muted: boolean;
  time: number;
  stage: number;
  stageName: string;
  score: number;
  seals: (number | null)[];
  swimmers: { s: number; u: number }[];
  stats: { hits: number; koi: number; saved: number; swims: number; leaps: number };
  course: { finish: number | null; stages: { kind: number; start: number; end: number }[] };
  raft: {
    s: number;
    u: number;
    speed: number;
    air: number;
    koi: number;
    dragon: number;
    crew: ("in" | "water" | "gone")[];
  };
};

type Feature = { s: number; u: number; r?: number; h?: number };

declare const window: {
  __THREE_GAME_TEST_HOOKS__: {
    seed(value: number): void;
    setState(state: "title" | "active-play" | "win" | "fail" | "stress"): Ride;
    snapshot(): Ride;
    advance(seconds: number): Ride;
  };
  __RAFT_TEST__: {
    launch(stage?: number, endless?: boolean): Ride;
    autopilot(on: boolean, dragon?: boolean): void;
    hold(on: boolean): void;
    draw(seconds: number): void;
    quality: { scale: number };
    place(s: number, u?: number, speed?: number): Ride;
    give(koi: number): Ride;
    eject(): Ride;
    lineAt(s: number): number;
    features(type: "rock" | "drop" | "boom" | "bar"): Feature[];
  };
};

const advance = (page: Page, seconds: number) =>
  page.evaluate((s) => window.__THREE_GAME_TEST_HOOKS__.advance(s), seconds);

// Test mode keeps full resolution for inspection. CI renders on the CPU, so rule checks drop it.
const drawLightly = (page: Page) => page.evaluate(() => {
  window.__RAFT_TEST__.quality.scale = 0.3;
  window.dispatchEvent(new Event("resize"));
});

test.describe("Claude Opus 5.6 Whitewater Run", {
  tag: ["@spec:whitewater-opus-5-6", "@game:whitewater/opus-5-6"],
}, () => {
  // Software WebGL can need seconds per frame, so rules are checked on the fixed-step clock.
  test.describe.configure({ timeout: 90_000 });
  test.use({ viewport: { width: 1280, height: 720 } });

  test("normal play hides the test interface and launches from the title", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto(GAME);
    await expect(page.locator("#load")).toHaveCount(0, { timeout: 60_000 });
    expect(await page.evaluate(() => [
      "__THREE_GAME_TEST_HOOKS__", "__THREE_GAME_DIAGNOSTICS__", "__RAFT_TEST__",
    ].filter((key) => key in window))).toEqual([]);

    await page.getByRole("button", { name: "Start at Lantern Night" }).click();
    await expect(page.getByRole("button", { name: "Start at Lantern Night" }))
      .toHaveAttribute("aria-pressed", "true");
    await page.getByRole("button", { name: "Ride the river" }).click();
    await expect(page.locator("#title")).toBeHidden();
    await expect(page.locator("#scoreSlip")).toBeInViewport({ ratio: 0.99 });
    await expect(page.locator("#banner h2")).toHaveText("Lantern Night");
    expect(errors).toEqual([]);
  });

  test.describe("on the fixed-step river", () => {
    test.beforeEach(async ({ page }) => {
      await page.goto(`${GAME}?test=1`);
      await page.waitForFunction(() => "__RAFT_TEST__" in window, null, { timeout: 60_000 });
      await expect(page.locator("#load")).toHaveCount(0, { timeout: 60_000 });
      await page.evaluate(() => window.__RAFT_TEST__.hold(true));
      await drawLightly(page);
    });

    test("replays a run exactly and freezes while paused", async ({ page }) => {
      const replay = () => page.evaluate(() => {
        const hooks = window.__THREE_GAME_TEST_HOOKS__;
        hooks.seed(7);
        window.__RAFT_TEST__.launch(1);
        window.__RAFT_TEST__.autopilot(true);
        return hooks.advance(12);
      });
      const first = await replay();
      expect(first.raft.s).toBeGreaterThan(first.course.stages[1].start + 100);
      expect(await replay()).toEqual(first);

      await page.keyboard.press("p");
      await expect(page.locator("#pause")).toBeVisible();
      expect((await advance(page, 2)).time).toBe(first.time);
      await page.keyboard.press("p");
      await expect(page.locator("#pause")).toBeHidden();
      await page.keyboard.press("m");
      const resumed = await advance(page, 0.5);
      expect(resumed.time).toBeCloseTo(first.time + 0.5);
      expect(resumed.muted).toBe(true);
    });

    test("steers both ways from the keyboard", async ({ page }) => {
      const start = await page.evaluate(() => {
        const ride = window.__RAFT_TEST__.launch(0);
        return ride.raft.u;
      });
      await page.keyboard.down("d");
      const right = await advance(page, 0.7);
      await page.keyboard.up("d");
      expect(right.raft.u).toBeGreaterThan(start + 1);
      await page.keyboard.down("ArrowLeft");
      const left = await advance(page, 1.2);
      await page.keyboard.up("ArrowLeft");
      expect(left.raft.u).toBeLessThan(right.raft.u - 1);
    });

    test("a held brace released before the logs clears them, and drifting in does not", async ({ page }) => {
      const approach = () => page.evaluate(() => {
        const raft = window.__RAFT_TEST__;
        const { start, end } = raft.launch(2).course.stages[2];
        const boom = raft.features("boom").find((f) => f.s > start && f.s < end)!;
        raft.place(boom.s - 16, raft.lineAt(boom.s), 18);
        return boom.s;
      });

      await approach();
      expect((await advance(page, 1.6)).stats.hits).toBe(1);

      const log = await approach();
      await page.keyboard.down("Space");
      await page.evaluate((s) => {
        const hooks = window.__THREE_GAME_TEST_HOOKS__;
        for (let i = 0; i < 200 && hooks.snapshot().raft.s < s - 4; i++) hooks.advance(1 / 60);
      }, log);
      await page.keyboard.up("Space");
      const cleared = await advance(page, 0.6);
      expect(cleared.stats.hits).toBe(0);
      expect(cleared.raft.s).toBeGreaterThan(log);
    });

    test("crew thrown overboard can be pulled back in", async ({ page }) => {
      const over = await page.evaluate(() => {
        window.__RAFT_TEST__.launch(0);
        window.__RAFT_TEST__.autopilot(true, false);
        window.__THREE_GAME_TEST_HOOKS__.advance(4);
        return window.__RAFT_TEST__.eject();
      });
      expect(over.swimmers).toHaveLength(1);
      expect(over.raft.crew.filter((seat) => seat === "in")).toHaveLength(3);
      const back = await advance(page, 8);
      expect(back.raft.crew).toEqual(["in", "in", "in", "in"]);
      expect(back.stats.saved).toBe(1);
    });

    test("losing everyone ends the run and the retry restores the crew", async ({ page }) => {
      await page.evaluate(() => {
        window.__RAFT_TEST__.hold(false);
        window.__THREE_GAME_TEST_HOOKS__.setState("fail");
      });
      await expect(page.locator("#fail")).toBeVisible();
      await page.getByRole("button", { name: "Try this print again" }).click();
      await expect(page.locator("#fail")).toBeHidden();
      const again = await advance(page, 0);
      expect(again.mode).toBe("play");
      expect(again.stage).toBe(1);
      expect(again.raft.crew).toEqual(["in", "in", "in", "in"]);
    });

    test("a full koi school wakes a dragon that breaks rocks", async ({ page }) => {
      const smash = async (koi: number) => {
        await page.evaluate((n) => {
          const raft = window.__RAFT_TEST__;
          const { start, end } = raft.launch(1).course.stages[1];
          const rock = raft.features("rock").find((f) => f.s > start + 60 && f.s < end)!;
          raft.place(rock.s - 14, rock.u, 18);
          raft.give(n);
        }, koi);
        await page.keyboard.press("Shift");
        return advance(page, 1.1);
      };
      const plain = await smash(23);
      expect(plain.raft.dragon).toBe(0);
      expect(plain.stats.hits).toBeGreaterThan(0);
      const dragon = await smash(24);
      expect(dragon.raft.dragon).toBeGreaterThan(5);
      expect(dragon.stats.hits).toBe(0);
    });

    test("no rock on the river can pin a paddling raft", async ({ page }) => {
      const stuck = await page.evaluate(() => {
        const raft = window.__RAFT_TEST__;
        const hooks = window.__THREE_GAME_TEST_HOOKS__;
        raft.launch(0);
        const rocks = raft.features("rock").filter((_, i) => i % 6 === 0);
        return rocks.filter((rock) => {
          raft.launch(0);
          raft.place(rock.s - 5, rock.u, 6);
          return hooks.advance(7).raft.s < rock.s + 5;
        }).map((rock) => Math.round(rock.s));
      });
      expect(stuck).toEqual([]);
    });

    test("every stage can be ridden to its gate and the Great Wave ends in the gallery", async ({ page }) => {
      const stages = await page.evaluate(() => {
        const raft = window.__RAFT_TEST__;
        const hooks = window.__THREE_GAME_TEST_HOOKS__;
        return [0, 1, 2, 3, 4].map((stage) => {
          raft.launch(stage);
          raft.autopilot(true, false);
          let ride = hooks.snapshot();
          for (let i = 0; i < 90 && ride.mode === "play" && ride.stage === stage; i++) ride = hooks.advance(1);
          return { mode: ride.mode, stage: ride.stage, sealed: ride.seals[stage] !== null };
        });
      });
      expect(stages).toEqual([1, 2, 3, 4, 5].map((stage) => ({ mode: "play", stage, sealed: true })));

      const sea = await page.evaluate(() => {
        const raft = window.__RAFT_TEST__;
        const hooks = window.__THREE_GAME_TEST_HOOKS__;
        raft.launch(5);
        raft.autopilot(true, false);
        let ride = hooks.snapshot();
        for (let i = 0; i < 60 && ride.mode === "play"; i++) ride = hooks.advance(1);
        // The leap plays out on drawn frames, then the last one becomes the print.
        for (let i = 0; i < 10; i++) raft.draw(0.2);
        return ride;
      });
      expect(sea.mode).toBe("finale");
      await expect(page.getByRole("heading", { name: "You rode the Great Wave" }))
        .toBeVisible();
      await expect(page.locator("#hero")).toHaveCSS("background-image", /data:image\/jpeg/);
    });
  });

  test("touch controls fit a landscape phone and pause the ride", async ({ browser }) => {
    const context = await browser.newContext({
      viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true,
    });
    const page = await context.newPage();
    await page.goto(`${GAME}?test=1`);
    await expect(page.locator("#load")).toHaveCount(0, { timeout: 60_000 });
    await drawLightly(page);
    await page.getByRole("button", { name: "Ride the river" }).tap();
    for (const id of ["#tBrace", "#tPause", "#scoreSlip", "#koiRow", "#crew"]) {
      await expect(page.locator(id)).toBeInViewport({ ratio: 0.99 });
    }
    await page.locator("#tPause").tap();
    await expect(page.locator("#pause")).toBeVisible();
    await page.getByRole("button", { name: "Keep paddling" }).tap();
    await expect(page.locator("#pause")).toBeHidden();
    await context.close();
  });
});
