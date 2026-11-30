import { audio, type Song } from "../engine/audio";
import { Loop, clamp, lerp, pick, randInt, type Game, type GameHooks } from "../engine/core";
import { Fx } from "../engine/fx";
import { Input, type Dir } from "../engine/input";
import { Stage } from "../engine/stage";
import { C, fish, groundShadow, moonCoin, rr, sprite, star, text, toonRect, yarnBall } from "../engine/toon";
import { assetsReady, type Images } from "../engine/assets";

const W = 640;
const H = 720;
const COLS = 16;
const ROWS = 16;
const CELL = 38;
const OX = (W - COLS * CELL) / 2;
const OY = 96;

const KITTENS = ["cat-glasses", "cat-beanie", "cat-bow", "cat-scar", "cat-monocle", "cat-crown", "cat-headphones"];
const DOGS = ["dog-cap", "dog-bandage", "dog-shades", "dog-sock", "dog-gold", "dog-bib"];
const SPRITES = ["cat-moustache", ...KITTENS, ...DOGS, "dog-dizzy"];

type Cell = { x: number; y: number };
type Seg = Cell & { px: number; py: number; img: string };
type Pickup = Cell & { kind: "fish" | "gold" | "yarn"; born: number; ttl: number };
type Dog = Cell & { px: number; py: number; dx: number; dy: number; img: string; born: number; every: number; acc: number };
type Box = Cell & { kind: "box" | "plant" };

const DIRS: Record<Dir, Cell> = { up: { x: 0, y: -1 }, down: { x: 0, y: 1 }, left: { x: -1, y: 0 }, right: { x: 1, y: 0 } };

const SONG: Song = {
  bpm: 132,
  lead: `E5 . G5 . A5 - G5 . E5 . C5 . D5 - . . E5 . G5 . A5 - C6 . B5 - G5 . A5 - . .
         A5 . C6 . D6 - C6 . A5 . G5 . E5 - . . G5 . E5 . D5 - E5 . C5 - - - . . . .`,
  bass: `C3 . . . C3 . G2 . A2 . . . A2 . E2 . F2 . . . F2 . C3 . G2 . . . G2 . B2 .
         F2 . . . F2 . C3 . C3 . . . E2 . G2 . F2 . . . G2 . . . C3 . . . C3 . . .`,
  drums: "k.h.s.h.k.k.s.h. k.h.s.h.k.h.s.hs",
  leadWave: "square",
};

const key = (c: Cell) => c.y * COLS + c.x;

class SnakeGame implements Game {
  private stage: Stage;
  private input: Input;
  private loop: Loop;
  private fx = new Fx();
  private mode: "idle" | "play" | "dying" | "over" = "idle";
  private snake: Seg[] = [];
  private dir: Cell = { x: 1, y: 0 };
  private queue: Cell[] = [];
  private pickups: Pickup[] = [];
  private dogs: Dog[] = [];
  private boxes: Box[] = [];
  private tick = 0;
  private interval = 0.16;
  private score = 0;
  private eaten = 0;
  private level = 1;
  private combo = 0;
  private comboT = 0;
  private slowT = 0;
  private t = 0;
  private dieT = 0;
  private banner = { text: "", t: 0 };
  private faceLeft = false;

  constructor(
    canvas: HTMLCanvasElement,
    private hooks: GameHooks,
    private img: Images,
  ) {
    this.stage = new Stage(canvas, W, H);
    this.input = new Input(this.stage);
    this.input.onSwipe = (d) => this.turn(d);
    this.loop = new Loop(
      (dt) => this.update(dt),
      () => this.render(),
    );
    this.reset();
    this.loop.start();
  }

  private reset() {
    this.snake = [];
    for (let i = 0; i < 3; i++) {
      const x = 6 - i;
      this.snake.push({ x, y: 8, px: x, py: 8, img: i === 0 ? "cat-moustache" : KITTENS[i % KITTENS.length] });
    }
    this.dir = { x: 1, y: 0 };
    this.queue = [];
    this.pickups = [];
    this.dogs = [];
    this.boxes = [];
    this.tick = 0;
    this.interval = 0.16;
    this.score = 0;
    this.eaten = 0;
    this.level = 1;
    this.combo = 0;
    this.comboT = 0;
    this.slowT = 0;
    this.fx.clear();
    this.spawnPickup("fish");
  }

  start() {
    this.reset();
    this.mode = "play";
    this.input.reset();
    this.banner = { text: "C'est parti !", t: 1.4 };
    audio.music(SONG);
    audio.play("meow");
  }

  idle() {
    this.reset();
    this.mode = "idle";
    audio.music(null);
  }

  setPaused(p: boolean) {
    this.loop.paused = p && this.mode !== "idle";
    if (this.mode === "play") audio.music(p ? null : SONG);
  }

  destroy() {
    this.loop.stop();
    this.input.destroy();
    this.stage.destroy();
  }

  // ---------- logique ----------

  private turn(d: Dir) {
    if (this.mode !== "play") return;
    const v = DIRS[d];
    const last = this.queue.length ? this.queue[this.queue.length - 1] : this.dir;
    if ((v.x !== 0 && v.x === -last.x) || (v.y !== 0 && v.y === -last.y)) return;
    if (v.x === last.x && v.y === last.y) return;
    if (this.queue.length < 3) this.queue.push(v);
  }

  private occupied(): Set<number> {
    const s = new Set<number>();
    this.snake.forEach((c) => s.add(key(c)));
    this.boxes.forEach((c) => s.add(key(c)));
    this.pickups.forEach((c) => s.add(key(c)));
    this.dogs.forEach((c) => s.add(key(c)));
    return s;
  }

  private freeCell(minDistFromHead = 3): Cell | null {
    const occ = this.occupied();
    const head = this.snake[0];
    for (let n = 0; n < 400; n++) {
      const c = { x: randInt(0, COLS - 1), y: randInt(0, ROWS - 1) };
      if (occ.has(key(c))) continue;
      if (head && Math.abs(c.x - head.x) + Math.abs(c.y - head.y) < minDistFromHead) continue;
      return c;
    }
    return null;
  }

  private spawnPickup(kind: Pickup["kind"]) {
    const c = this.freeCell(kind === "fish" ? 2 : 5);
    if (!c) return;
    this.pickups.push({ ...c, kind, born: this.t, ttl: kind === "fish" ? Infinity : kind === "gold" ? 6 : 8 });
  }

  private spawnDog() {
    const c = this.freeCell(7);
    if (!c) return;
    const horiz = Math.random() < 0.5;
    this.dogs.push({
      ...c,
      px: c.x,
      py: c.y,
      dx: horiz ? (Math.random() < 0.5 ? 1 : -1) : 0,
      dy: horiz ? 0 : Math.random() < 0.5 ? 1 : -1,
      img: pick(DOGS),
      born: this.t,
      every: Math.max(2, 4 - Math.floor(this.level / 3)),
      acc: 0,
    });
    audio.play("bark", 1.1);
  }

  private addBoxes(n: number) {
    for (let i = 0; i < n; i++) {
      const c = this.freeCell(6);
      if (!c) return;
      // pas collé à un bord pour ne pas créer de cul-de-sac
      if (c.x === 0 || c.y === 0 || c.x === COLS - 1 || c.y === ROWS - 1) continue;
      this.boxes.push({ ...c, kind: Math.random() < 0.6 ? "box" : "plant" });
    }
  }

  private levelUp() {
    this.level++;
    this.banner = { text: `Niveau ${this.level} !`, t: 1.6 };
    audio.play("power");
    this.addBoxes(this.level <= 6 ? 2 : 1);
    if (this.level === 2 || this.level === 4 || this.level === 6 || this.level === 9) this.spawnDog();
  }

  private blocked(c: Cell, ignoreTail: boolean) {
    if (c.x < 0 || c.y < 0 || c.x >= COLS || c.y >= ROWS) return true;
    if (this.boxes.some((b) => b.x === c.x && b.y === c.y)) return true;
    const body = ignoreTail ? this.snake.slice(0, -1) : this.snake;
    return body.some((s) => s.x === c.x && s.y === c.y);
  }

  /** Pilote automatique de l'écran titre : va vers le poisson sans se cogner. */
  private autopilot() {
    const head = this.snake[0];
    const target = this.pickups[0] ?? { x: 8, y: 8 };
    const options = (Object.keys(DIRS) as Dir[])
      .map((d) => DIRS[d])
      .filter((v) => !(v.x === -this.dir.x && v.y === -this.dir.y))
      .filter((v) => !this.blocked({ x: head.x + v.x, y: head.y + v.y }, true))
      .map((v) => {
        const n = { x: head.x + v.x, y: head.y + v.y };
        // espace libre autour (évite de s'enfermer)
        let free = 0;
        for (const w of Object.values(DIRS)) if (!this.blocked({ x: n.x + w.x, y: n.y + w.y }, true)) free++;
        return { v, score: Math.abs(n.x - target.x) + Math.abs(n.y - target.y) - free * 1.5 };
      })
      .sort((a, b) => a.score - b.score);
    if (options.length) this.dir = options[0].v;
  }

  private step() {
    if (this.mode === "idle") this.autopilot();
    else if (this.queue.length) this.dir = this.queue.shift()!;
    if (this.dir.x) this.faceLeft = this.dir.x < 0;

    const head = this.snake[0];
    const next = { x: head.x + this.dir.x, y: head.y + this.dir.y };
    const eat = this.pickups.find((p) => p.x === next.x && p.y === next.y);
    const willGrow = !!eat;

    if (this.blocked(next, !willGrow) || this.dogs.some((d) => d.x === next.x && d.y === next.y && this.t - d.born > 1.2)) {
      if (this.mode === "idle") {
        this.reset();
        return;
      }
      this.die();
      return;
    }

    for (const s of this.snake) {
      s.px = s.x;
      s.py = s.y;
    }
    const tail = this.snake[this.snake.length - 1];
    const tailPrev = { x: tail.x, y: tail.y };
    for (let i = this.snake.length - 1; i > 0; i--) {
      this.snake[i].x = this.snake[i - 1].x;
      this.snake[i].y = this.snake[i - 1].y;
    }
    head.x = next.x;
    head.y = next.y;

    if (eat) {
      this.pickups = this.pickups.filter((p) => p !== eat);
      this.snake.push({ x: tailPrev.x, y: tailPrev.y, px: tailPrev.x, py: tailPrev.y, img: pick(KITTENS) });
      const cx = OX + (next.x + 0.5) * CELL;
      const cy = OY + (next.y + 0.5) * CELL;
      if (this.mode === "play") {
        this.combo = this.comboT > 0 ? Math.min(this.combo + 1, 5) : 1;
        this.comboT = 3;
        const base = eat.kind === "gold" ? 50 : eat.kind === "yarn" ? 25 : 10;
        const pts = base * this.combo;
        this.score += pts;
        this.fx.text(cx, cy - 20, `+${pts}`, eat.kind === "gold" ? C.goldLight : "#fff", 24);
        if (eat.kind === "fish") {
          this.eaten++;
          audio.play("eat", 1 + this.combo * 0.06);
          if (this.eaten % 8 === 0) this.levelUp();
          if (this.eaten % 5 === 0 && !this.pickups.some((p) => p.kind === "gold")) this.spawnPickup("gold");
          if (this.eaten % 11 === 0 && !this.pickups.some((p) => p.kind === "yarn")) this.spawnPickup("yarn");
          this.interval = Math.max(0.075, this.interval - 0.0035);
        } else if (eat.kind === "gold") {
          audio.play("coin");
          this.fx.stars(cx, cy, 10);
        } else {
          audio.play("power");
          this.slowT = 6;
          this.banner = { text: "Pelote : ralenti !", t: 1.4 };
        }
        if (this.snake.length % 6 === 0) audio.play("meow", 1 + Math.random() * 0.3);
      }
      this.fx.burst(cx, cy, 10, eat.kind === "gold" ? [C.gold, C.goldLight] : ["#4fb3ff", "#bfe6ff", "#fff"], { speed: 180, size: 5 });
      this.fx.ring(cx, cy, "#fff", 26);
      if (eat.kind === "fish") this.spawnPickup("fish");
    }
  }

  private stepDogs(dt: number) {
    for (const d of this.dogs) {
      if (this.t - d.born < 1.2) continue;
      d.acc += dt;
      const every = this.interval * d.every * (this.slowT > 0 ? 1.6 : 1);
      if (d.acc < every) continue;
      d.acc -= every;
      d.px = d.x;
      d.py = d.y;
      const tryMove = (dx: number, dy: number) => {
        const n = { x: d.x + dx, y: d.y + dy };
        const occupiedByOther = this.dogs.some((o) => o !== d && o.x === n.x && o.y === n.y);
        const hitsBody = this.snake.slice(1).some((s) => s.x === n.x && s.y === n.y);
        const hitsFood = this.pickups.some((p) => p.x === n.x && p.y === n.y);
        if (n.x < 0 || n.y < 0 || n.x >= COLS || n.y >= ROWS || occupiedByOther || hitsBody || hitsFood) return false;
        if (this.boxes.some((b) => b.x === n.x && b.y === n.y)) return false;
        d.x = n.x;
        d.y = n.y;
        return true;
      };
      if (!tryMove(d.dx, d.dy)) {
        d.dx = -d.dx;
        d.dy = -d.dy;
        if (!tryMove(d.dx, d.dy)) {
          // coincé : tourne d'un quart de tour
          [d.dx, d.dy] = [d.dy, d.dx];
          tryMove(d.dx, d.dy);
        }
      }
      const head = this.snake[0];
      if (this.mode === "play" && d.x === head.x && d.y === head.y) this.die();
    }
  }

  private die() {
    if (this.mode !== "play") return;
    this.mode = "dying";
    this.dieT = 0;
    audio.music(null);
    audio.play("hit");
    audio.play("bark", 0.9);
    this.fx.shake(14);
    this.fx.flash("#ff4060", 0.45);
    const h = this.snake[0];
    this.fx.stars(OX + (h.x + 0.5) * CELL, OY + (h.y + 0.5) * CELL, 12);
  }

  private update(dt: number) {
    this.t += dt;
    this.fx.update(dt);
    this.banner.t = Math.max(0, this.banner.t - dt);
    if (this.mode === "dying") {
      this.dieT += dt;
      if (this.dieT > 0.25 && this.dieT - dt <= 0.25) audio.play("lose");
      if (this.dieT > 1.6) {
        this.mode = "over";
        this.hooks.gameOver({
          score: this.score,
          title: "Attrapé !",
          detail: `Ta bande comptait ${this.snake.length - 1} chats · niveau ${this.level}`,
        });
      }
      this.input.endStep();
      return;
    }
    if (this.mode === "over") return;

    this.comboT = Math.max(0, this.comboT - dt);
    if (this.comboT === 0) this.combo = 0;
    this.slowT = Math.max(0, this.slowT - dt);
    const interval = this.mode === "idle" ? 0.12 : this.interval * (this.slowT > 0 ? 1.6 : 1);
    this.tick += dt;
    while (this.tick >= interval) {
      this.tick -= interval;
      this.step();
      if (this.mode !== "play" && this.mode !== "idle") break;
    }
    this.stepDogs(dt);
    this.pickups = this.pickups.filter((p) => this.t - p.born < p.ttl);
    this.input.endStep();
  }

  // ---------- rendu ----------

  private cellCenter(x: number, y: number) {
    return { x: OX + (x + 0.5) * CELL, y: OY + (y + 0.5) * CELL };
  }

  private drawRoom(ctx: CanvasRenderingContext2D) {
    // mur du salon
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, "#7b3fb4");
    g.addColorStop(1, "#4d2280");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = "rgba(255,255,255,0.05)";
    for (let x = 0; x < W; x += 40) ctx.fillRect(x, 0, 18, H);
    // parquet
    ctx.fillStyle = "#a8683a";
    ctx.fillRect(0, OY - 12, W, H);
    ctx.strokeStyle = "rgba(60,30,10,0.35)";
    ctx.lineWidth = 2;
    for (let y = OY - 12; y < H; y += 22) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(W, y);
      ctx.stroke();
      const off = ((y / 22) % 2) * 60;
      for (let x = off; x < W; x += 120) {
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x, y + 22);
        ctx.stroke();
      }
    }
    // tapis
    toonRect(ctx, OX - 8, OY - 8, COLS * CELL + 16, ROWS * CELL + 16, 18, "#c8323f", 5);
    rr(ctx, OX - 2, OY - 2, COLS * CELL + 4, ROWS * CELL + 4, 12);
    ctx.save();
    ctx.clip();
    for (let y = 0; y < ROWS; y++) {
      for (let x = 0; x < COLS; x++) {
        ctx.fillStyle = (x + y) % 2 ? "#f6dcae" : "#efcd94";
        ctx.fillRect(OX + x * CELL, OY + y * CELL, CELL, CELL);
      }
    }
    // motifs du tapis
    ctx.strokeStyle = "rgba(200,50,63,0.18)";
    ctx.lineWidth = 3;
    for (let i = 1; i < 4; i++) {
      rr(ctx, OX + i * 3 * CELL - CELL, OY + i * 3 * CELL - CELL, (COLS - i * 6 + 2) * CELL, (ROWS - i * 6 + 2) * CELL, 20);
      ctx.stroke();
    }
    ctx.restore();
    ctx.lineWidth = 3;
    ctx.strokeStyle = "#f5b700";
    rr(ctx, OX - 2, OY - 2, COLS * CELL + 4, ROWS * CELL + 4, 12);
    ctx.stroke();
  }

  private drawBox(ctx: CanvasRenderingContext2D, b: Box) {
    const { x, y } = this.cellCenter(b.x, b.y);
    groundShadow(ctx, x, y + CELL * 0.42, CELL * 0.95, 0.3);
    if (b.kind === "box") {
      toonRect(ctx, x - CELL * 0.46, y - CELL * 0.5, CELL * 0.92, CELL * 0.92, 4, "#c98b4c", 3);
      ctx.fillStyle = "#a96f36";
      ctx.fillRect(x - CELL * 0.43, y - CELL * 0.47, CELL * 0.86, CELL * 0.2);
      ctx.fillStyle = "#e8c48a";
      ctx.fillRect(x - CELL * 0.08, y - CELL * 0.47, CELL * 0.16, CELL * 0.86);
      ctx.strokeStyle = C.ink;
      ctx.lineWidth = 2;
      ctx.strokeRect(x - CELL * 0.08, y - CELL * 0.47, CELL * 0.16, CELL * 0.86);
    } else {
      // plante en pot
      ctx.fillStyle = C.grassDark;
      for (let i = -2; i <= 2; i++) {
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(i * 0.45 + Math.sin(this.t * 2 + b.x) * 0.05);
        ctx.beginPath();
        ctx.ellipse(0, -CELL * 0.35, CELL * 0.12, CELL * 0.32, 0, 0, Math.PI * 2);
        ctx.fillStyle = i % 2 ? C.grass : C.grassDark;
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = C.ink;
        ctx.stroke();
        ctx.restore();
      }
      ctx.beginPath();
      ctx.moveTo(x - CELL * 0.36, y - CELL * 0.08);
      ctx.lineTo(x + CELL * 0.36, y - CELL * 0.08);
      ctx.lineTo(x + CELL * 0.26, y + CELL * 0.44);
      ctx.lineTo(x - CELL * 0.26, y + CELL * 0.44);
      ctx.closePath();
      ctx.fillStyle = "#d9653b";
      ctx.fill();
      ctx.lineWidth = 3;
      ctx.strokeStyle = C.ink;
      ctx.lineJoin = "round";
      ctx.stroke();
    }
  }

  private drawPickup(ctx: CanvasRenderingContext2D, p: Pickup) {
    const { x, y } = this.cellCenter(p.x, p.y);
    const age = this.t - p.born;
    const pop = Math.min(1, age * 4);
    const s = pop * (1 + Math.sin(this.t * 6) * 0.06);
    const left = p.ttl - age;
    if (left < 2 && Math.floor(this.t * 10) % 2 === 0) return; // clignote avant de disparaître
    groundShadow(ctx, x, y + CELL * 0.38, CELL * 0.7, 0.25);
    const bob = Math.sin(this.t * 4 + p.x) * 3;
    ctx.save();
    ctx.translate(x, y + bob - 2);
    ctx.scale(s, s);
    if (p.kind === "fish") fish(ctx, 0, 0, CELL * 0.95, "#4fb3ff", Math.sin(this.t * 3) * 0.15);
    else if (p.kind === "gold") {
      ctx.save();
      ctx.globalAlpha = 0.35 + Math.sin(this.t * 8) * 0.15;
      star(ctx, 0, 0, CELL * 0.75, C.goldLight, this.t, 0);
      ctx.restore();
      fish(ctx, 0, 0, CELL * 1.05, C.gold, Math.sin(this.t * 3) * 0.15);
    } else yarnBall(ctx, 0, 0, CELL * 0.4, "#ff5fa2", this.t);
    ctx.restore();
  }

  private drawSnake(ctx: CanvasRenderingContext2D, k: number) {
    const pts = this.snake.map((s) => this.cellCenter(lerp(s.px, s.x, k), lerp(s.py, s.y, k)));
    // « corps » : une écharpe de fourrure qui relie la bande
    if (pts.length > 1) {
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.beginPath();
      pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
      ctx.strokeStyle = C.ink;
      ctx.lineWidth = CELL * 0.62;
      ctx.stroke();
      ctx.strokeStyle = C.catPurple;
      ctx.lineWidth = CELL * 0.46;
      ctx.stroke();
      ctx.strokeStyle = "rgba(255,255,255,0.18)";
      ctx.lineWidth = CELL * 0.12;
      ctx.stroke();
    }
    const dying = this.mode === "dying";
    for (let i = this.snake.length - 1; i >= 0; i--) {
      const p = pts[i];
      const s = this.snake[i];
      const isHead = i === 0;
      const bob = Math.sin(this.t * 12 - i * 0.8) * (isHead ? 1.5 : 2.5);
      const h = isHead ? CELL * 1.7 : CELL * 1.3;
      let img = this.img[s.img];
      let rot = Math.sin(this.t * 6 - i * 0.6) * 0.08;
      if (dying) {
        rot += Math.sin(this.dieT * 30 + i) * 0.2;
        if (isHead) img = this.img["cat-scar"];
      }
      groundShadow(ctx, p.x, p.y + CELL * 0.45, h * 0.7, 0.18);
      sprite(ctx, img, p.x, p.y + bob + h * 0.38, h, { ay: 0.85, flip: this.faceLeft, rot });
    }
  }

  private drawDog(ctx: CanvasRenderingContext2D, d: Dog) {
    const age = this.t - d.born;
    const dk = clamp(d.acc / (this.interval * d.every), 0, 1);
    const p = this.cellCenter(lerp(d.px, d.x, dk), lerp(d.py, d.y, dk));
    const warming = age < 1.2;
    if (warming) {
      ctx.save();
      ctx.globalAlpha = 0.5 + Math.sin(age * 20) * 0.3;
      ctx.strokeStyle = C.red;
      ctx.lineWidth = 4;
      ctx.setLineDash([6, 6]);
      ctx.beginPath();
      ctx.arc(p.x, p.y, CELL * 0.7, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
    const h = CELL * 1.6;
    const bob = Math.abs(Math.sin(this.t * 9 + d.x)) * -4;
    groundShadow(ctx, p.x, p.y + CELL * 0.45, h * 0.6, 0.3);
    sprite(ctx, this.img[d.img], p.x, p.y + h * 0.4 + bob, h * (warming ? Math.min(1, age * 1.5) : 1), {
      ay: 0.9,
      flip: d.dx > 0,
      alpha: warming ? 0.75 : 1,
      rot: Math.sin(this.t * 9) * 0.06,
    });
  }

  private drawHud(ctx: CanvasRenderingContext2D) {
    toonRect(ctx, 12, 12, W - 24, 64, 20, "rgba(26,16,32,0.55)", 0);
    moonCoin(ctx, 48, 44, 18, this.t * 2);
    text(ctx, this.score.toLocaleString("fr-FR"), 74, 46, 30, "#fff", { align: "left" });
    sprite(ctx, this.img["cat-crown"], 232, 46, 44);
    text(ctx, `× ${this.snake.length - 1}`, 256, 46, 26, C.catBelly, { align: "left" });
    text(ctx, `Niv. ${this.level}`, 380, 46, 24, C.goldLight, { align: "left" });
    if (this.combo > 1) {
      const a = clamp(this.comboT / 3, 0, 1);
      text(ctx, `Combo x${this.combo}`, W / 2, OY + 26, 26, C.goldLight, { alpha: a });
    }
    if (this.slowT > 0) {
      yarnBall(ctx, OX + 24, OY + 24, 13, "#ff5fa2", this.t);
      text(ctx, `${Math.ceil(this.slowT)}s`, OX + 44, OY + 26, 22, "#ffb3d6", { align: "left" });
    }
  }

  private render() {
    const ctx = this.stage.ctx;
    this.stage.begin();
    ctx.save();
    this.fx.applyShake(ctx);
    this.drawRoom(ctx);
    const interval = this.mode === "idle" ? 0.12 : this.interval * (this.slowT > 0 ? 1.6 : 1);
    const k = this.mode === "dying" || this.mode === "over" ? 1 : clamp(this.tick / interval, 0, 1);
    for (const b of this.boxes) this.drawBox(ctx, b);
    for (const p of this.pickups) this.drawPickup(ctx, p);
    for (const d of this.dogs) this.drawDog(ctx, d);
    this.drawSnake(ctx, k);
    this.fx.draw(ctx);
    ctx.restore();

    if (this.mode !== "idle") this.drawHud(ctx);
    if (this.banner.t > 0) {
      const a = Math.min(1, this.banner.t * 2);
      const s = 1 + Math.max(0, this.banner.t - 1.2) * 1.5;
      ctx.save();
      ctx.translate(W / 2, OY + (ROWS * CELL) / 2);
      ctx.scale(s, s);
      text(ctx, this.banner.text, 0, 0, 46, C.goldLight, { alpha: a });
      ctx.restore();
    }
    if (this.slowT > 0) {
      ctx.save();
      ctx.globalAlpha = 0.12 + Math.sin(this.t * 4) * 0.04;
      ctx.fillStyle = "#ff5fa2";
      ctx.fillRect(0, 0, W, H);
      ctx.restore();
    }
    this.fx.drawFlash(ctx, W, H);
  }
}

export async function createSnake(canvas: HTMLCanvasElement, hooks: GameHooks): Promise<Game> {
  const img = await assetsReady(SPRITES);
  return new SnakeGame(canvas, hooks, img);
}
