import { expect, test, type Page } from "@playwright/test";

type Tray = {
  mode: string;
  busy: boolean;
  moves: number;
  score: number;
  level: number;
  needs: number[];
  board: number[];
  specials: string[];
  hint: [number, number] | null;
  legal: [number, number] | null;
  shuffles: number;
  chain: number;
  fusion: string;
  aiming: boolean;
  aimAt: number;
  cursor: number;
  effects: number;
  code: string;
  ice: number[];
  sauce: boolean[];
  stars: number[];
};

type Fixture = Pick<Tray, "board"> & Partial<Pick<Tray, "moves" | "needs" | "specials">>;

declare global {
  interface Window {
    sushi: {
      state(): Tray;
      start(level: number, seed?: number): void;
      step(a: number, b?: number): void;
      load(fixture: Fixture): void;
      point(index: number): { x: number; y: number };
    };
  }
}

// A diagonal pattern has neither triples nor legal swaps.
const deadTray = () => Array.from({ length: 64 }, (_, i) => ((i >> 3) + i % 8) % 6);

// Bringing the zero at index 10 up to index 2 completes the top row.
function setupLine(length: number) {
  const board = deadTray();
  board.fill(0, 0, length);
  board[2] = 1;
  board[10] = 0;
  return board;
}

const state = (page: Page) => page.evaluate(() => window.sushi.state());

async function settle(page: Page) {
  await page.waitForFunction(() => !window.sushi.state().busy);
  return state(page);
}

async function prepare(page: Page, fixture: Fixture) {
  await page.evaluate((data) => window.sushi.load(data), fixture);
  return settle(page);
}

async function drag(page: Page, a: number, b: number) {
  const [from, to] = await page.evaluate(([i, j]) => [
    window.sushi.point(i), window.sushi.point(j),
  ], [a, b]);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 4 });
  await page.mouse.up();
  return settle(page);
}

test.describe("Sushi Tide", {
  tag: ["@spec:tile-matching-astra", "@game:tile-matching/gpt-6-3-astra"],
}, () => {
  test.use({ viewport: { width: 1280, height: 720 } });

  test.beforeEach(async ({ page }) => {
    await page.goto("/games/tile-matching/gpt-6-3-astra/index.html?test=1");
    expect((await state(page)).mode).toBe("title");
    await page.keyboard.press("Enter");
    await settle(page);
  });

  test("opens a playable tray, pauses and offers a working hint", async ({ page }) => {
    const drawingState = () => page.locator("canvas").evaluate((canvas: HTMLCanvasElement) => {
      const ctx = canvas.getContext("2d")!;
      return { opacity: ctx.globalAlpha, matrix: Array.from(ctx.getTransform().toFloat32Array()) };
    });
    const initialDrawing = await drawingState();
    const opening = await state(page);
    expect(opening.mode).toBe("play");
    expect(opening.board).toHaveLength(64);
    expect(new Set(opening.board).size).toBe(6);
    await page.keyboard.press("p");
    expect((await state(page)).mode).toBe("pause");
    await page.keyboard.press("p");
    await page.keyboard.press("h");
    const { hint } = await state(page);
    expect(hint).not.toBeNull();
    expect(hint!.every((i) => opening.specials[i])).toBe(true);
    const after = await drag(page, ...hint!);
    expect(after.moves).toBe(opening.moves - 1);
    expect(after.score).toBeGreaterThanOrEqual(390);
    // Fading callouts must not leak opacity or shake into the next frame.
    expect(await drawingState()).toEqual(initialDrawing);
    expect(after.legal).not.toBeNull();
  });

  test("invalid swaps bounce back and keyboard matches fill the ticket", async ({ page }) => {
    const start = await prepare(page, { board: setupLine(3), needs: [6, 6, 0, 0, 0, 0] });
    const bounced = await drag(page, 62, 63);
    expect(bounced.board).toEqual(start.board);
    expect(bounced.moves).toBe(start.moves);
    expect(bounced.score).toBe(0);
    await prepare(page, { board: start.board });
    for (const key of ["ArrowRight", "ArrowRight", "Space", "ArrowDown"]) {
      await page.keyboard.press(key);
    }
    const after = await settle(page);
    expect(after.moves).toBe(start.moves - 1);
    expect(after.needs[0]).toBeLessThanOrEqual(3);
  });

  test("four and five in a line make different specials", async ({ page }) => {
    await prepare(page, { board: setupLine(4) });
    expect((await drag(page, 10, 2)).specials).toContain("row");
    await prepare(page, { board: setupLine(5) });
    const { specials, board } = await drag(page, 10, 2);
    const wild = specials.indexOf("wild");
    expect(wild).toBeGreaterThanOrEqual(0);
    const neighbor = wild ^ 1;
    const type = board[neighbor];
    const count = board.filter((t) => t === type).length;
    const before = await state(page);
    const after = await drag(page, wild, neighbor);
    expect(after.score - before.score).toBeGreaterThanOrEqual((count + 1) * 10);
  });

  test("falling pieces complete a second order on the same move", async ({ page }) => {
    const board = deadTray();
    // Swap 34 into 26 to match three 3s. The 4 at 18 falls next to 27 and 28.
    board[25] = board[34] = 3;
    board[27] = board[28] = 4;
    await prepare(page, { board, needs: [0, 0, 0, 3, 3, 0], moves: 1 });
    const after = await drag(page, 34, 26);
    expect(after.chain).toBeGreaterThanOrEqual(2);
    expect(after.score).toBeGreaterThanOrEqual(30 + 2 * 30);
    expect(after.mode).toBe("clear");
  });

  test("a dead tray reshuffles without spending a move", async ({ page }) => {
    const before = await state(page);
    const after = await prepare(page, { board: deadTray() });
    expect(after.shuffles).toBe(before.shuffles + 1);
    expect(after.moves).toBe(before.moves);
    expect(after.legal).not.toBeNull();
  });

  test("a last-move win awards stars and opens the next stop", async ({ page }) => {
    await prepare(page, { board: setupLine(3), needs: [3, 0, 0, 0, 0, 0], moves: 1 });
    const after = await drag(page, 10, 2);
    expect(after.mode).toBe("clear");
    expect(after.stars[0]).toBeGreaterThan(0);
    await expect(page.locator('[role="grid"]')).toHaveAttribute("aria-busy", "false");
    await expect(page.getByRole("status")).toContainText("Order served");
    await expect.poll(async () => (await state(page)).effects).toBe(0);
    await page.keyboard.press("Enter");
    expect((await settle(page)).level).toBe(2);
  });

  test("failed orders and keyboard restart both retry the current stop", async ({ page }) => {
    await page.evaluate(() => window.sushi.start(7));
    await prepare(page, { board: setupLine(3), needs: [6, 6, 0, 0, 0, 0], moves: 1 });
    expect((await drag(page, 10, 2)).mode).toBe("over");
    await page.keyboard.press("Enter");
    const fresh = await settle(page);
    expect(fresh).toMatchObject({ mode: "play", level: 7, score: 0 });
    await drag(page, ...fresh.legal!);
    await page.keyboard.press("p");
    await page.keyboard.press("r");
    expect(await settle(page)).toMatchObject({ mode: "play", level: 7, score: 0, moves: fresh.moves });
  });

  test("all 36 stops open with playable layouts and distinct objectives", async ({ page }) => {
    const stops = await page.evaluate(() => Array.from({ length: 36 }, (_, index) => {
      window.sushi.start(index + 1, 20261218);
      const { level, board, legal, needs, ice, sauce } = window.sushi.state();
      return { level, legal, needs, ice, sauce, board };
    }));
    for (const [index, stop] of stops.entries()) {
      expect(stop.level).toBe(index + 1);
      expect(stop.legal, "Dead opening at stop " + stop.level).not.toBeNull();
      expect(stop.needs.some(Boolean)).toBe(true);
    }
    expect(stops[1].ice.some(Boolean)).toBe(true);
    expect(stops[3].board).toContain(7);
    expect(stops[6].sauce.some(Boolean)).toBe(true);
    const ferry = stops[18];
    expect(ferry.needs[8]).toBe(2);
    expect(ferry.sauce.filter(Boolean)).toHaveLength(2);
    ferry.sauce.forEach((spill, i) => {
      if (spill) expect(ferry.board[i]).toBeGreaterThanOrEqual(0);
    });
    const shapes = new Set(stops.map(({ board }) => board.map((n) => n < 0 ? "#" : ".").join("")));
    expect(shapes.size).toBeGreaterThanOrEqual(6);
  });

  test("adjacent powers fuse without a normal match", async ({ page }) => {
    const outcomes = await page.evaluate((board) => {
      const pairs = [["row", "col"], ["row", "bomb"], ["bomb", "bomb"], ["wild", "col"], ["wild", "wild"]];
      return pairs.map(([first, second]) => {
        window.sushi.start(1, 91);
        const specials = Array(64).fill("");
        specials[27] = first;
        specials[28] = second;
        window.sushi.load({ board, specials, needs: [99, 0, 0, 0, 0, 0], moves: 12 });
        window.sushi.step(27, 28);
        const { moves, score, busy, legal, fusion } = window.sushi.state();
        return { moves, score, busy, legal, fusion };
      });
    }, deadTray());
    for (const result of outcomes) {
      expect(result.moves).toBe(11);
      expect(result.score).toBeGreaterThanOrEqual(150);
      expect(result.legal).not.toBeNull();
      expect(result.busy).toBe(false);
    }
    expect(new Set(outcomes.map((o) => o.fusion)).size).toBe(outcomes.length);
    expect(outcomes[4].score).toBeGreaterThanOrEqual(640);
  });

  test("Aurora fires the original power even when no other tiles share its color", async ({ page }) => {
    const scores = await page.evaluate(() => {
      const game = window.sushi;
      return ["row", "col", "bomb"].map((power) => {
        game.start(1);
        // Only the partner has type 5. No converted copies can fire on its behalf.
        const board = Array.from({ length: 64 }, (_, i) => ((i >> 3) + i % 8) % 5);
        board[28] = 5;
        const specials = Array(64).fill("");
        specials[27] = "wild";
        specials[28] = power;
        game.load({ board, specials, needs: [99, 0, 0, 0, 0, 0] });
        game.step(27, 28);
        return game.state().score;
      });
    });
    // The row includes both partners. The column also clears the adjacent rainbow.
    expect(scores[0]).toBeGreaterThanOrEqual(80);
    expect(scores[1]).toBeGreaterThanOrEqual(90);
    expect(scores[2]).toBeGreaterThanOrEqual(90);
  });

  test("the final board can be won by playing through all four objectives", async ({ page }) => {
    // A replay of Royal Omakase. Single numbers aim a charged cut, pairs swap neighbors.
    const result = await page.evaluate(() => {
      const game = window.sushi;
      game.start(36, 4463);
      const opening = game.state();
      const turns = [
        [35, 43], [42, 43], [53, 61], [28, 36], [63], [27, 28], [52, 60],
        [33, 34], [19, 27], [12, 13], [27, 28], [1], [9, 10], [48], [33, 41], [54], [29, 30],
      ];
      for (const [a, b] of turns) game.step(a, b);
      return { opening, final: game.state() };
    });
    expect(result.opening.needs.filter(Boolean)).toHaveLength(4);
    expect(result.final.needs.every((n) => n === 0)).toBe(true);
    expect(result.final.mode).toBe("win");
    expect(result.final.stars[35]).toBeGreaterThan(0);
  });

  test("the tray exposes the selection and ticket to assistive technology", async ({ page }) => {
    const grid = page.getByRole("grid", { name: "Sushi tray" });
    await expect(grid.getByRole("gridcell")).toHaveCount(64);
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("Space");
    await expect(grid.getByRole("gridcell", { selected: true })).toHaveAccessibleName(/row 1 column 2/i);
    await expect(page.getByRole("status")).toContainText(/salmon/i);
  });

  test("pausing mid-cut settles announcements and keyboard resume restores tray focus", async ({ page }) => {
    const grid = page.locator('[role="grid"]');
    await grid.focus();
    await page.keyboard.press("f");
    await page.keyboard.press("Space");
    await expect(grid).toHaveAttribute("aria-busy", "true");
    await page.keyboard.press("p");
    await expect(grid).toBeHidden();
    await expect(grid).toHaveAttribute("aria-busy", "false");
    const status = page.getByRole("status");
    await expect(status).toContainText("Paused");
    // Replacing identical live text every frame can cause repeated announcements.
    const stable = await status.evaluate(async (element) => {
      const message = element.firstChild;
      await new Promise(requestAnimationFrame);
      await new Promise(requestAnimationFrame);
      return element.firstChild === message;
    });
    expect(stable).toBe(true);
    await page.keyboard.press("Enter");
    await expect(grid).toBeFocused();
    await settle(page);
    await expect(grid).toHaveAttribute("aria-busy", "false");
    await expect(grid).toHaveAttribute("aria-activedescendant", "sushi-0");
  });

  test("a route code restores an earned stop without browser storage", async ({ page }) => {
    const code = await page.evaluate(() => {
      const game = window.sushi;
      game.start(1, 364);
      game.step(27, 28);
      game.step(25);
      game.step(10, 18);
      return game.state().code;
    });
    // Match the site's opaque iframe, which cannot read the standalone game's save.
    await page.setContent('<iframe title="Game" sandbox="allow-scripts allow-pointer-lock" src="/games/tile-matching/gpt-6-3-astra/index.html?test=1"></iframe>');
    const game = page.frameLocator("iframe");
    const canvas = game.locator("canvas");
    await expect(canvas).toBeVisible();
    await canvas.click({ position: { x: 10, y: 10 } });
    await page.keyboard.press("l");
    await page.keyboard.press("c");
    const input = game.getByRole("textbox", { name: /route code/i });
    await input.fill(code);
    await input.press("Enter");
    await expect(input).toBeHidden();
    const restored = await canvas.evaluate(() => window.sushi.state());
    expect(restored.stars[0]).toBe(3);
    expect(restored.code).toBe(code);
  });

  test("a charged chef cut spends charge instead of a move", async ({ page }) => {
    const before = await state(page);
    await page.keyboard.press("f");
    expect((await state(page)).aiming).toBe(true);
    const point = await page.evaluate(() => window.sushi.point(27));
    await page.mouse.move(point.x, point.y);
    expect((await state(page)).aimAt).toBe(27);
    await page.mouse.click(point.x, point.y);
    const after = await settle(page);
    expect(after.aiming).toBe(false);
    expect(after.cursor).toBe(27);
    expect(after.moves).toBe(before.moves);
    expect(after.score).toBeGreaterThan(0);
  });
});
