import { expect, test } from "@playwright/test";

const game = "/games/perihelion/gpt-6-3-astra/index.html";
type Plan = { tick: number; heading: number; burn: number };
type Flight = { tick: number; mail: number; result: string; relative: number };
type State = {
  mode: string;
  level: number;
  score: number;
  grade: string;
  basin: number;
  mail: number;
  limit: number;
  dock: number;
  reach: number;
  margin: number;
  remaining: number;
  witness: Plan;
  aim: Plan;
  forecast: Flight;
  probe: Flight;
  yaw: number;
  zoom: number;
};

declare const window: {
  __THREE_GAME_TEST_HOOKS__: {
    snapshot(): State;
    advance(seconds: number): State;
  };
  __POST_TEST__: {
    route(index: number, seed?: number): State;
    plan(values: Partial<Plan>): State;
    fire(): State;
    audit(): { closure: number; drift: number };
  };
};

test.describe("Perihelion Post · GPT 6.3 Astra", {
  tag: ["@spec:perihelion-astra", "@game:perihelion/gpt-6-3-astra"],
}, () => {
  test.use({ viewport: { width: 1280, height: 720 } });
  test.describe.configure({ timeout: 90_000 });

  test("normal entry coaches a keyboard launch without exposing test controls", async ({ page }) => {
    await page.goto(game);
    await expect(page.locator("#start")).toBeVisible();
    expect(await page.evaluate(() => ["__POST_TEST__", "__THREE_GAME_TEST_HOOKS__",
      "__THREE_GAME_DIAGNOSTICS__"].filter(key => key in window))).toEqual([]);
    await page.keyboard.press("Enter");
    await expect(page.locator("#coach")).toContainText("1.67");
    await page.keyboard.press("ArrowUp");
    await expect(page.locator("#outcome")).toHaveText("Delivered");
    await page.keyboard.press("Space");
    await expect(page.locator("#fire")).toContainText("Hold");
    await page.keyboard.press("p");
    await expect(page.locator("#fire")).toContainText("Resume");
    await page.keyboard.press("r");
    await expect(page.locator("#fire")).toContainText("Launch");
    await page.locator("#manual").click();
    await expect(page.locator("#back")).toBeInViewport();
  });

  test("all seven windows shrink and plotted witnesses match live capture exactly", async ({ page }) => {
    await page.goto(game + "?test=1");
    const { flights, audit, replay } = await page.evaluate(() => {
      const post = window.__POST_TEST__, hooks = window.__THREE_GAME_TEST_HOOKS__;
      function fly(index: number, seed?: number) {
        const route = post.route(index, seed);
        const plan = post.plan(route.witness);
        post.fire();
        const end = hooks.advance(90);
        return { route, forecast: plan.forecast, probe: end.probe, mode: end.mode };
      }
      const flights = Array.from({ length: 7 }, (_, i) => fly(i));
      return { flights, audit: post.audit(), replay: [fly(8, 394), fly(8, 394)] };
    });
    expect(audit.closure).toBeLessThan(1e-8);
    expect(audit.drift).toBeLessThan(1e-5);
    expect(flights[0].route.grade).toBe("Gentle");
    expect(flights[6].route.grade).toBe("Needle");
    for (const [i, { route }] of flights.entries()) {
      if (!i) continue;
      for (const key of ["basin", "limit", "dock", "reach", "margin"] as const) {
        expect(route[key]).toBeLessThan(flights[i - 1].route[key]);
      }
    }
    expect(replay[0]).toEqual(replay[1]);
    for (const { route, forecast, probe, mode } of [...flights, ...replay]) {
      expect(mode).toBe("win");
      expect(probe).toEqual(forecast);
      expect(probe.mail).toBe(route.mail);
      expect(probe.relative).toBeLessThanOrEqual(route.limit);
    }
  });

  test("arrival speed, corrections, hold, mouse aim and camera controls", async ({ page }) => {
    await page.goto(game + "?test=1");
    const failed = await page.evaluate(() => {
      const post = window.__POST_TEST__;
      post.route(6);
      post.plan({ tick: 215, heading: 15, burn: 1.72 });
      post.fire();
      return window.__THREE_GAME_TEST_HOOKS__.advance(90);
    });
    expect(failed.probe.mail).toBe(failed.mail);
    expect(failed.probe.relative).toBeGreaterThan(failed.limit);
    expect(failed.probe.result).toBe("Too fast");
    await page.locator("#start").click();
    await page.mouse.move(640, 310);
    await page.mouse.down({ button: "right" });
    await page.mouse.move(714, 330);
    await page.mouse.up({ button: "right" });
    await page.mouse.wheel(0, -125);
    await page.mouse.click(550, 316);
    const aimed = await page.evaluate(() => window.__THREE_GAME_TEST_HOOKS__.snapshot());
    expect(aimed.yaw).not.toBe(0);
    expect(aimed.zoom).toBeGreaterThan(1);
    expect(aimed.aim.heading).not.toBe(15);
    expect(aimed.aim.burn).toBeLessThanOrEqual(aimed.remaining);

    const launch = await page.evaluate(() => {
      const post = window.__POST_TEST__;
      post.plan(post.route(0).witness);
      post.fire();
      return window.__THREE_GAME_TEST_HOOKS__.advance(2);
    });
    await page.keyboard.press("p");
    await page.keyboard.press("ArrowUp");
    const held = await page.evaluate(() => window.__THREE_GAME_TEST_HOOKS__.advance(3));
    expect(held.probe.tick).toBe(launch.probe.tick);
    await page.keyboard.press("Space");
    const end = await page.evaluate(() => window.__THREE_GAME_TEST_HOOKS__.advance(50));
    expect(end.remaining).toBeCloseTo(launch.remaining - 0.05);
    expect(end.probe).toEqual(held.forecast);
    expect(end.score).toBeGreaterThan(0);
    await page.keyboard.press("Enter");
    await expect(page.locator("#name")).toHaveText("Rosewater");
  });
});
