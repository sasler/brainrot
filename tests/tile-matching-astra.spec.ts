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
};

type Fixture = Pick<Tray, "board"> & Partial<Pick<Tray, "moves" | "needs">>;

declare global {
  interface Window {
    sushi: {
      state(): Tray;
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
    const after = await drag(page, ...hint!);
    expect(after.moves).toBe(opening.moves - 1);
    expect(after.score).toBeGreaterThan(0);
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

  test("the last move can finish a shift or the entire service", async ({ page }) => {
    for (let level = 1; level <= 3; level++) {
      const current = await state(page);
      expect(current.level).toBe(level);
      expect(current.needs.filter(Boolean)).toHaveLength(level + 1);
      await prepare(page, { board: setupLine(3), needs: [3, 0, 0, 0, 0, 0], moves: 1 });
      expect((await drag(page, 10, 2)).mode).toBe(level === 3 ? "win" : "clear");
      await page.keyboard.press("Enter");
      await settle(page);
    }
    expect((await state(page)).level).toBe(1);
  });

  test("unfilled orders end the run and retry resets the score", async ({ page }) => {
    await prepare(page, { board: setupLine(3), needs: [6, 6, 0, 0, 0, 0], moves: 1 });
    expect((await drag(page, 10, 2)).mode).toBe("over");
    await page.keyboard.press("Enter");
    expect(await settle(page)).toMatchObject({ mode: "play", level: 1, score: 0 });
  });
});
