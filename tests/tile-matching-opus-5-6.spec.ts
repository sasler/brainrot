import { expect, test, type Page } from "@playwright/test";

const GAME = "/games/tile-matching/opus-5-6/index.html";
const EMERALD = 2;

type Piece = { kind: "glass" | "frost" | "shade"; type: number; power: string; lock: number; hp: number } | null;
type State = {
  scene: string;
  overlay: string;
  busy: boolean;
  aiming: boolean;
  selected: number;
  cursor: number;
  level: number;
  moves: number;
  used: number;
  budget: number;
  score: number;
  kiln: number;
  need: number[];
  left: number;
  coats: number;
  beam: number;
  over: string;
  stars: number;
  chain: number;
  roses: number;
  soot: number[];
  lit: number[];
  stone: boolean[];
  tiles: Piece[];
  legal: [number, number][];
};
type Fixture = {
  board: (number | null)[];
  powers?: Record<number, string>;
  kinds?: Record<number, string>;
  soot?: number[];
  hp?: number;
  moves?: number;
  used?: number;
  kiln?: number;
  remaining?: number[];
};
type Beat = { k: string; title?: string; made?: { power: string }[]; shards?: { twin: boolean }[]; out?: unknown[] };

// Snapshot types stay local: every version exposes its own shape.
declare const window: {
  clerestory: {
    rush(on?: boolean): void;
    start(level: number, seed?: number): void;
    vigil(seed?: number): void;
    scene(name: string, arg?: number): void;
    act(kind: "swap" | "fire" | "flood", ...cells: number[]): boolean;
    load(fixture: Fixture): void;
    drawn(): unknown[][];
    point(cell: number): { x: number; y: number };
    advise(): number[];
    state(): State;
  };
};
declare const TALE: { name: string }[];
declare const PLANS: { plan: string }[];
declare const Game: new (options: { level?: number; seed?: number; endless?: boolean }) => {
  budget: number; over: string; kiln: number; stars: number; tiles: Piece[]; stone: boolean[]; need: number[]; moves: number; left: number;
  hint(): number[]; swap(a: number, b: number): Beat[] | null; fire(i: number): Beat[] | null; flood(i: number): Beat[] | null;
};
declare function glaze(win: unknown, scale: number): { tex: WebGLTexture; panes: unknown[] };
declare const gl: WebGL2RenderingContext;

const state = (page: Page) => page.evaluate(() => window.clerestory.state());

// Rows step by two, so nothing lines up and no swap is legal.
const quiet = () => Array.from({ length: 64 }, (_, i) => ((i >> 3) * 2 + (i % 8)) % 6);

async function load(page: Page, fixture: Fixture, level = 1) {
  await page.evaluate(([data, l]) => {
    window.clerestory.start(l as number, 7);
    window.clerestory.load(data as Fixture);
  }, [fixture, level] as const);
}
const swap = async (page: Page, a: number, b: number) => {
  await page.evaluate(([i, j]) => window.clerestory.act("swap", i, j), [a, b]);
  return state(page);
};

test.describe("Claude Opus 5.6 Clerestory", {
  tag: ["@spec:tile-matching-opus-5-6", "@game:tile-matching/opus-5-6"],
}, () => {
  test.describe.configure({ timeout: 90_000 });
  test.use({ viewport: { width: 1280, height: 720 } });

  test("plays by mouse and keyboard from the title without exposing test hooks", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto(GAME);
    await expect(page.getByRole("button", { name: /let the light in/i })).toBeVisible();
    expect(await page.evaluate(() => "clerestory" in window)).toBe(false);

    await page.goto(`${GAME}?test=1`);
    await page.keyboard.press("Enter");
    const settled = () => page.waitForFunction(() => {
      const s = window.clerestory.state();
      return s.scene === "play" && !s.busy;
    }, null, { timeout: 45_000 });
    await settled();
    const opening = await state(page);

    const [a, b] = opening.legal[0];
    const [from, to] = await page.evaluate(([i, j]) => [window.clerestory.point(i), window.clerestory.point(j)], [a, b]);
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(to.x, to.y, { steps: 4 });
    await page.mouse.up();
    await expect.poll(async () => (await state(page)).moves).toBe(opening.moves - 1);
    await settled();
    await expect(page.locator("#moves")).toHaveText(String(opening.moves - 1));

    const next = await state(page);
    const [c, d] = next.legal[0];
    for (let at = next.cursor; at % 8 !== c % 8; at += at % 8 < c % 8 ? 1 : -1) {
      await page.keyboard.press(at % 8 < c % 8 ? "ArrowRight" : "ArrowLeft");
    }
    for (let row = next.cursor >> 3; row !== c >> 3; row += row < c >> 3 ? 1 : -1) {
      await page.keyboard.press(row < c >> 3 ? "ArrowDown" : "ArrowUp");
    }
    await page.keyboard.press("Space");
    expect((await state(page)).selected).toBe(c);
    await page.keyboard.press(d - c === 1 ? "ArrowRight" : "ArrowDown");
    await expect.poll(async () => (await state(page)).moves).toBe(next.moves - 1);

    await page.keyboard.press("p");
    await expect(page.getByRole("dialog", { name: "Paused" })).toBeVisible();
    await page.keyboard.press("p");
    await expect(page.getByRole("dialog", { name: "Paused" })).toBeHidden();
    expect(errors).toEqual([]);
  });

  test.describe("rules", () => {
    test.beforeEach(async ({ page }) => {
      await page.goto(`${GAME}?test=1`);
      await page.waitForFunction(() => "clerestory" in window);
    });

    test("illegal swaps cost nothing and a match lights panes", async ({ page }) => {
      const board = quiet();
      board[40] = board[41] = board[50] = EMERALD;
      await load(page, { board });
      const before = await state(page);
      expect((await swap(page, 0, 1)).moves).toBe(before.moves);
      const after = await swap(page, 50, 42);
      expect(after.moves).toBe(before.moves - 1);
      expect(after.left).toBeLessThan(before.left);
      expect(after.lit.filter(Boolean).length).toBeGreaterThan(0);
      expect(after.tiles.every((t, i) => after.stone[i] || t)).toBe(true);
    });

    test("glass matched inside the sunbeam counts twice", async ({ page }) => {
      // Emerald lands in columns 0, 1 and 2 while the two-column beam starts over it, half leaves it, then passes.
      const pieces = await page.evaluate((base) => [0, 7, 14].map((used) => {
        const board = [...base];
        board[56] = board[57] = board[50] = 2;
        window.clerestory.start(2, 7);
        window.clerestory.load({ board, used });
        const { beam, need: [, , before] } = window.clerestory.state();
        window.clerestory.act("swap", 50, 58);
        return [beam, before - window.clerestory.state().need[2]];
      }), quiet());
      expect(pieces).toEqual([[0, 5], [2, 4], [5, 3]]);
    });

    test("four, a square, a corner and five forge the four powers", async ({ page }) => {
      const forged = await page.evaluate((base) => {
        // Emerald cells, then the swap that completes the pattern.
        const patterns: [number[], number, number][] = [
          [[56, 57, 59, 50], 50, 58],
          [[48, 56, 49, 58], 58, 57],
          [[42, 50, 56, 57, 59], 59, 58],
          [[56, 57, 59, 60, 50], 50, 58],
        ];
        return patterns.map(([cells, a, b]) => {
          const game = new Game({ level: 1, seed: 3 });
          game.tiles = base.map((type, i) => ({
            id: 900 + i, kind: "glass", type: cells.includes(i) ? 2 : type === 2 ? 4 : type, power: "", lock: 0, hp: 0,
          }));
          return game.swap(a, b)?.find((beat) => beat.k === "clear")?.made?.map((m) => m.power) ?? [];
        });
      }, quiet());
      expect(forged.map((powers) => powers[0])).toEqual(["row", "dove", "burst", "prism"]);
    });

    test("every pair of powers fuses and a lone power can be fired", async ({ page }) => {
      const results = await page.evaluate((base) => {
        const pairs = [["row", "col"], ["row", "burst"], ["burst", "burst"], ["dove", "dove"], ["dove", "burst"], ["prism", "row"], ["prism", "prism"], ["prism", ""]];
        const make = () => {
          const game = new Game({ level: 16, seed: 11 });
          game.tiles = base.map((type, id) => ({ id: 900 + id, kind: "glass", type, power: "", lock: 0, hp: 0 }));
          return game;
        };
        const fused = pairs.map(([p, q]) => {
          const game = make();
          Object.assign(game.tiles[27]!, { power: p, type: p === "prism" ? -1 : 0 });
          Object.assign(game.tiles[28]!, { power: q, type: q === "prism" ? -1 : 1 });
          const wave = game.swap(27, 28)!.find((beat) => beat.k === "clear")!;
          return { title: wave.title!, cleared: wave.out!.length };
        });
        const alone = make();
        alone.tiles[27]!.power = "row";
        const fired = alone.fire(27)!.find((beat) => beat.k === "clear")!.out!.length;
        return { fused, fired, spent: alone.budget - alone.moves };
      }, quiet());
      const titles = results.fused.map((r) => r.title);
      expect(new Set(titles).size).toBe(titles.length);
      expect(results.fused.map((r) => r.cleared >= 10)).toEqual(titles.map(() => true));
      expect(results.fused[6].cleared).toBe(64);
      expect(results.fired).toBe(8);
      expect(results.spent).toBe(1);
    });

    test("soot, lead, frost and shade each get in the way and can be cleared", async ({ page }) => {
      const board = quiet();
      board[56] = board[57] = board[50] = EMERALD;
      const soot = Array(64).fill(0);
      soot[56] = 1;
      await load(page, { board, soot, kinds: { 57: "lead", 48: "frost", 59: "shade", 63: "frost" }, hp: 1 });
      const before = await state(page);
      expect(before.legal.some((move) => move.includes(57))).toBe(false);
      const first = await page.evaluate(() => {
        window.clerestory.act("swap", 50, 58);
        return window.clerestory.state();
      });
      expect(first.soot[56]).toBe(0);
      expect(first.tiles.filter((t) => t?.lock)).toHaveLength(0);
      expect(first.tiles.filter((t) => t?.kind === "shade")).toHaveLength(0);
      // The frost beside the match cracked; the one across the board did not.
      expect(first.tiles.filter((t) => t?.kind === "frost")).toHaveLength(1);
    });

    test("shade spreads only while it is left alone", async ({ page }) => {
      const board = quiet();
      board[56] = board[57] = board[50] = EMERALD;
      await load(page, { board, kinds: { 7: "shade" } });
      const after = await swap(page, 50, 58);
      expect(after.tiles.filter((t) => t?.kind === "shade").length).toBe(2);
    });

    test("a hot kiln floods a colour without spending daylight", async ({ page }) => {
      await load(page, { board: quiet(), kiln: 22 }, 2);
      await page.keyboard.press("f");
      const before = await state(page);
      expect(before.aiming).toBe(true);
      const cell = before.tiles.findIndex((t, i) => t?.type === EMERALD && i % 8 > 3 && i % 8 < 7 && i > 8 && i < 55);
      const { x, y } = await page.evaluate((i) => window.clerestory.point(i), cell);
      await page.mouse.click(x, y);
      const after = await state(page);
      expect(after.moves).toBe(before.moves);
      expect(before.need[EMERALD] - after.need[EMERALD]).toBeGreaterThanOrEqual(9);
      expect(after.kiln).toBeLessThan(22);
    });

    test("a dead board is relaid without spending a second move", async ({ page }) => {
      const board = quiet();
      board[56] = board[57] = board[50] = EMERALD;
      await load(page, { board });
      const after = await swap(page, 50, 58);
      expect(after.legal.length + after.tiles.filter((t) => t?.power).length).toBeGreaterThan(0);
      const relaid = await page.evaluate((dead) => {
        const game = new Game({ level: 1, seed: 5 }) as InstanceType<typeof Game> & { shuffle(beats: Beat[]): void; anyMove(): boolean };
        game.tiles = dead.map((type, id) => ({ id: 900 + id, kind: "glass", type, power: "", lock: 0, hp: 0 }));
        const stuck = !game.anyMove(), beats: Beat[] = [];
        game.shuffle(beats);
        return { stuck, moves: game.budget - game.moves, playable: game.anyMove(), kinds: beats.map((b) => b.k) };
      }, quiet());
      expect(relaid).toMatchObject({ stuck: true, moves: 0, playable: true });
      expect(relaid.kinds[0]).toBe("shuffle");
    });

    test("a hint to fire a lone power says how, and stays until it is fired", async ({ page }) => {
      // A player's board: no swap is left, only the lancet at row 4, column 1.
      const board = ["RG.OB.BO", "PO.PO.GR", "GPGPRORO", "RBBORGWB", "GGOWWPPO", "OBRGBRWR", "RPOOBBPR", "WRBGPRWW"]
        .join("").split("").map((c) => (c === "." ? null : "ROGBPW".indexOf(c)));
      await load(page, { board, powers: { 24: "col" }, moves: 12 }, 17);
      const before = await state(page);
      expect(before.legal).toEqual([]);
      const nudge = page.locator("#nudge");
      await expect(nudge).toBeHidden();

      await page.keyboard.press("h");
      await expect(nudge).toHaveText("Click twice");
      await expect(page.locator("#tip")).toHaveText(/No swaps left.*Lancet.*click it twice/);
      const label = (await nudge.boundingBox())!;
      const under = await page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.id, [label.x + label.width / 2, label.y + label.height / 2]);
      expect(under).toBe("glass");

      const { x, y } = await page.evaluate(() => window.clerestory.point(24));
      await page.mouse.click(x, y);
      await expect(nudge).toHaveText("Once more");
      await page.mouse.click(x, y);
      await expect(nudge).toBeHidden();
      expect((await state(page)).moves).toBe(before.moves - 1);
    });

    test("finishing the picture reveals it, awards suns and leads to the next window", async ({ page }) => {
      const board = quiet();
      board[56] = board[57] = board[50] = EMERALD;
      await load(page, { board, remaining: [0, 0, 3, 0, 0, 0], moves: 9 });
      const won = await swap(page, 50, 58);
      expect(won).toMatchObject({ over: "won", scene: "reveal", stars: 3, left: 0 });
      await expect(page.getByRole("heading", { name: "Daybreak" })).toBeVisible();
      await expect(page.locator("#revealSuns")).toHaveAttribute("aria-label", "3 of 3 suns");
      await page.keyboard.press("Enter");
      await expect.poll(async () => (await state(page)).level).toBe(2);
      expect((await state(page)).scene).toBe("play");
    });

    test("nightfall offers one candle, then a fresh start", async ({ page }) => {
      const board = quiet();
      board[56] = board[57] = board[50] = EMERALD;
      await load(page, { board, moves: 1 }, 3);
      expect((await swap(page, 50, 58)).over).toBe("lost");
      await expect(page.getByRole("heading", { name: "Night fell" })).toBeVisible();
      await page.getByRole("button", { name: /light a candle/i }).click();
      expect(await state(page)).toMatchObject({ over: "", moves: 5, overlay: "" });

      await page.evaluate(() => {
        for (let k = 0; k < 9 && !window.clerestory.state().over; k++) {
          const s = window.clerestory.state();
          if (s.legal.length) window.clerestory.act("swap", ...s.legal[0]);
          else window.clerestory.act("fire", s.tiles.findIndex((t) => t?.power));
        }
      });
      const end = await state(page);
      if (end.over === "lost") {
        await expect(page.getByRole("button", { name: /light a candle/i })).toBeHidden();
        await page.keyboard.press("r");
        expect(await state(page)).toMatchObject({ level: 3, over: "", score: 0, moves: end.budget });
      } else {
        expect(end.stars).toBe(1);
      }
    });

    test("a finished rose buys daylight and hangs a new one", async ({ page }) => {
      await page.evaluate((base) => {
        const board = [...base];
        board[56] = board[57] = board[50] = 2;
        window.clerestory.vigil(4);
        const need = window.clerestory.state().need;
        const remaining = need.map((n, c) => (c === 2 ? Math.min(3, n) : 0));
        if (!remaining[2]) remaining[2] = 3;
        window.clerestory.load({ board, remaining, moves: 2 });
        window.clerestory.act("swap", 50, 58);
      }, quiet());
      const after = await state(page);
      expect(after.roses).toBe(1);
      expect(after.moves).toBe(2 - 1 + 14);
      expect(after.left).toBeGreaterThan(50);
      expect(after.over).toBe("");
    });
  });

  test("the animated board still matches the rules after a rose hangs and the glass is relaid", async ({ page }) => {
    await page.goto(`${GAME}?test=1`);
    await page.waitForFunction(() => "clerestory" in window);
    await page.evaluate((base) => {
      const board = [...base];
      board[56] = board[57] = board[50] = 2;
      window.clerestory.vigil(4);
      window.clerestory.load({ board, remaining: [0, 0, 3, 0, 0, 0], moves: 6 });
      window.clerestory.rush(false);
      window.clerestory.act("swap", 50, 58);
    }, quiet());
    await page.waitForFunction(() => !window.clerestory.state().busy, null, { timeout: 60_000 });
    const [after, drawn] = await page.evaluate(() => [window.clerestory.state(), window.clerestory.drawn()] as const);
    expect(after.roses).toBe(1);
    expect(drawn).toEqual(after.tiles.map((t, i) => (t ? [[t.kind, t.type, t.power, t.lock, t.hp, i % 8, i >> 3, after.soot[i]]] : [])));
  });

  test("all twenty windows are distinct, visible pane by pane, and winnable", async ({ page }) => {
    await page.goto(`${GAME}?test=1`);
    await page.waitForFunction(() => "clerestory" in window);
    const report = await page.evaluate(() => TALE.map((win, k) => {
      const map = glaze(win, 2), W = 200, H = 420, frame = gl.createFramebuffer(), px = new Uint8Array(W * H * 4);
      gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, map.tex, 0);
      gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, px);
      gl.deleteFramebuffer(frame);
      gl.deleteTexture(map.tex);
      // Glass clear of the lead, in picture units, for each pane.
      const area = Array(map.panes.length + 1).fill(0);
      for (let i = 0; i < px.length; i += 4) if (px[i + 1] > 57 && px[i] <= map.panes.length) area[px[i]] += .25;

      let wins = 0;
      for (let seed = 1; seed <= 6; seed++) {
        const game = new Game({ level: k + 1, seed });
        for (let guard = 0; !game.over && guard < 60; guard++) {
          const wanted = game.need.indexOf(Math.max(...game.need)), target = game.tiles.findIndex((t) => t?.type === wanted);
          if (game.kiln >= 22 && target >= 0) { game.flood(target); continue; }
          const [a, b] = game.hint();
          if (b === undefined) game.fire(a); else game.swap(a, b);
        }
        if (game.over === "won") wins++;
      }
      return { name: win.name, smallest: Math.min(...area.slice(1)), wins };
    }));
    expect(new Set(report.map((r) => r.name)).size).toBe(20);
    expect(await page.evaluate(() => PLANS.filter((p) => p.plan && p.plan.replaceAll("/", "").length !== 64).length)).toBe(0);
    for (const { name, smallest, wins } of report) {
      expect(smallest, `${name} hides a pane`).toBeGreaterThan(4);
      expect(wins, `${name} is not reliably winnable`).toBeGreaterThanOrEqual(3);
    }
  });

  test("seasons open at their first window and essential UI stays on screen", async ({ page }) => {
    await page.goto(`${GAME}?test=1`);
    await page.waitForFunction(() => "clerestory" in window);
    await page.keyboard.press("w");
    await expect(page.getByRole("heading", { name: "Summer" })).toBeVisible();
    await expect(page.getByRole("button", { name: /I\. Daybreak/ })).toBeEnabled();
    await expect(page.getByRole("button", { name: /II\. The Tallest Tree/ })).toBeDisabled();
    await page.getByRole("button", { name: "Winter" }).click();
    await expect(page.getByRole("button", { name: /XI\. The Mountain/ })).toBeEnabled();

    await page.evaluate(() => window.clerestory.start(8, 2));
    for (const id of ["#moves", "#score", "#needs", "#kiln", "#tools", "#storyLine", "#tip"]) {
      await expect(page.locator(id)).toBeInViewport({ ratio: 1 });
    }
    const corners = await page.evaluate(() => [0, 63].map((i) => window.clerestory.point(i)));
    expect(corners[0].y).toBeGreaterThan(40);
    expect(corners[1].y).toBeLessThan(680);
  });

  test("the sandboxed frame plays without storage", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.route("**/frame-host", (route) => route.fulfill({
      contentType: "text/html",
      body: `<iframe title="Game" sandbox="allow-scripts allow-pointer-lock" style="width:1200px;height:660px" src="${GAME}"></iframe>`,
    }));
    await page.goto("/frame-host");
    const frame = page.frameLocator("iframe");
    await frame.getByRole("button", { name: /let the light in/i }).click();
    await expect(frame.locator("#moves")).toHaveText("15", { timeout: 45_000 });
    await expect(frame.locator("#needs li:not([hidden])")).toHaveCount(4);
    expect(errors).toEqual([]);
  });
});
