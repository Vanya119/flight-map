import { geoDistance, geoGraticule10, geoInterpolate, geoOrthographic, geoPath } from 'd3-geo';
import { feature, mesh } from 'topojson-client';
import type { FeatureCollection, MultiLineString } from 'geojson';
import low from 'world-atlas/countries-110m.json';
import detailedUrl from 'world-atlas/countries-50m.json?url';
import type { Place } from './types.ts';

export interface Route {
  from: Place;
  to: Place;
  planned: boolean;
  /** Цвет линии «r,g,b», по умолчанию цвет раздела. */
  color?: string;
  /** Выгнуть линию в другую сторону, чтобы полёт и поезд между теми же городами не слились. */
  flip?: boolean;
}

interface World { all: FeatureCollection; borders: MultiLineString }
type LonLat = [number, number];

const CONTINENTS: [string, LonLat][] = [
  ['ЕВРОПА', [18, 51]], ['АЗИЯ', [92, 46]], ['АФРИКА', [20, 6]], ['СЕВЕРНАЯ АМЕРИКА', [-101, 46]],
  ['ЮЖНАЯ АМЕРИКА', [-60, -14]], ['АВСТРАЛИЯ', [134, -25]], ['АНТАРКТИДА', [40, -80]],
];
const MIN_ZOOM = 0.8;
const MAX_ZOOM = 30;
const FONT = '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const ease = (t: number) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);
const at = (p: Place): LonLat => [p.lon, p.lat];

const RAD = Math.PI / 180;
/**
 * Линия маршрута: дуга большого круга, слегка выгнутая к югу, чтобы маршрут читался как полёт.
 * Это только рисунок, километры считаются по кратчайшему пути.
 */
function routePoint(from: LonLat, to: LonLat, flip = false): (t: number) => LonLat {
  const vec = ([lon, lat]: LonLat) =>
    [Math.cos(lat * RAD) * Math.cos(lon * RAD), Math.cos(lat * RAD) * Math.sin(lon * RAD), Math.sin(lat * RAD)];
  const [a, b] = [vec(from), vec(to)];
  let n = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const length = Math.hypot(...n) || 1;
  const side = n[2] > 0 !== flip ? -1 : 1;
  n = n.map((v) => (v / length) * side);
  const bend = Math.min(geoDistance(from, to) * 0.13, 0.2);
  const base = geoInterpolate(from, to);
  return (t) => {
    const k = Math.tan(bend * Math.sin(Math.PI * t));
    const [x, y, z] = vec(base(t) as LonLat).map((v, i) => v + n[i] * k);
    return [Math.atan2(y, x) / RAD, Math.atan2(z, Math.hypot(x, y)) / RAD];
  };
}
const routeLine = (r: Route, end = 1): LonLat[] => {
  const point = routePoint(at(r.from), at(r.to), r.flip);
  return Array.from({ length: 41 }, (_, i) => point((i / 40) * end));
};

const parseWorld = (topo: any): World => ({
  all: feature(topo, topo.objects.countries) as unknown as FeatureCollection,
  borders: mesh(topo, topo.objects.countries, (a: unknown, b: unknown) => a !== b) as MultiLineString,
});

export class Globe {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private projection = geoOrthographic().clipAngle(90).precision(0.4);
  private low = parseWorld(low);
  private high: World | null = null;
  /** Цвет линий как «r,g,b» и значок, который едет по новому маршруту. */
  private look = { color: '43,140,255', icon: 'plane' as 'plane' | 'train', maxZoom: 1 };
  private idle = false;
  /** Планету можно вращать и приближать, но булавки не нажимаются. */
  private viewOnly = false;
  private slowFrames = 0;
  private width = 0;
  private height = 0;
  private insets = { top: 0, bottom: 0 };
  /** Центр взгляда: долгота и широта. */
  private center: LonLat = [60, 38];
  private zoom = 1;
  private routes: (Route & { line: LonLat[] })[] = [];
  private pins: Place[] = [];
  private visited = new Set<string>();
  private selected: string | null = null;
  private frame = 0;
  private moving = false;
  private velocity: LonLat = [0, 0];
  private flight: { from: LonLat; to: LonLat; zoom0: number; zoom1: number; start: number; ms: number } | null = null;
  private drawing: { route: Route; start: number; ms: number } | null = null;
  private pointers = new Map<number, [number, number]>();
  private pinch = 0;
  private dragged = 0;
  private lastMove = 0;
  private readonly calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  onSelect: (place: Place | null) => void = () => {};

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d')!;
    new ResizeObserver(() => this.resize()).observe(canvas);
    this.bind();
    this.resize();
    // Подробные берега догружаются после первого кадра.
    fetch(detailedUrl)
      .then((r) => r.json())
      .then((topo) => {
        this.high = parseWorld(topo);
        this.redraw();
      })
      .catch(() => {});
  }

  setLook(color: string, icon: 'plane' | 'train', maxZoom: number) {
    this.look = { color, icon, maxZoom };
    this.redraw();
  }

  /** На стартовом экране планета медленно вращается сама. */
  setIdle(idle: boolean) {
    this.viewOnly = idle;
    this.idle = idle && !this.calm;
    if (idle) {
      this.select(null);
      this.flyTo([this.center[0], 30], 1, 600);
    }
    this.redraw();
  }

  setInsets(top: number, bottom: number) {
    this.insets = { top, bottom };
    this.redraw();
  }

  setData(routes: Route[], visited: Set<string>) {
    const unique = new Map<string, Route>();
    const pins = new Map<string, Place>();
    for (const r of routes) {
      const key = [r.from.code, r.to.code].sort().join();
      const known = unique.get(key);
      if (!known || (known.planned && !r.planned)) unique.set(key, r);
      pins.set(r.from.code, r.from);
      pins.set(r.to.code, r.to);
    }
    this.routes = [...unique.values()].map((r) => ({ ...r, line: routeLine(r) }));
    // На общей карте один город может прийти из двух справочников: оставляем одну булавку.
    this.pins = [...pins.values()].filter(
      (p, i, all) => !all.slice(0, i).some((q) => q.name === p.name && geoDistance(at(p), at(q)) < 0.01),
    );
    this.visited = visited;
    if (this.selected && !pins.has(this.selected)) this.select(null);
    this.redraw();
  }

  /** Повернуть планету так, чтобы были видны все маршруты. */
  overview() {
    if (!this.pins.length) return;
    let [x, y, z] = [0, 0, 0];
    for (const p of this.pins) {
      const [lon, lat] = at(p).map((d) => (d * Math.PI) / 180);
      x += Math.cos(lat) * Math.cos(lon);
      y += Math.cos(lat) * Math.sin(lon);
      z += Math.sin(lat);
    }
    const deg = 180 / Math.PI;
    const middle: LonLat = [Math.atan2(y, x) * deg, clamp(Math.atan2(z, Math.hypot(x, y)) * deg, -75, 75)];
    // Короткие поездки на поезде без приближения превратились бы в точку.
    const reach = Math.min(Math.max(...this.pins.map((p) => geoDistance(at(p), middle)), 0.02), Math.PI / 2);
    const zoom = clamp(0.45 / Math.sin(reach), 1, this.look.maxZoom);
    if (zoom < 1.3) middle[1] = clamp(middle[1] - 8, -60, 60);
    this.flyTo(middle, zoom, 900);
  }

  /** Показать маршрут: подлететь к нему и прочертить линию. */
  playRoute(route: Route) {
    const angle = geoDistance(at(route.from), at(route.to));
    const middle = geoInterpolate(at(route.from), at(route.to))(0.5) as LonLat;
    this.flyTo(middle, clamp(0.55 / Math.sin(Math.max(angle / 2, 0.02)), 1, Math.max(4, this.look.maxZoom)), 1000);
    if (!this.calm) this.drawing = { route, start: performance.now() + 700, ms: 1800 };
    this.redraw();
  }

  private flyTo(to: LonLat, zoom: number, ms: number) {
    this.velocity = [0, 0];
    if (this.calm) {
      this.center = to;
      this.zoom = zoom;
      this.flight = null;
    } else this.flight = { from: this.center, to, zoom0: this.zoom, zoom1: zoom, start: performance.now(), ms };
    this.redraw();
  }

  private select(code: string | null) {
    this.selected = code;
    this.onSelect(this.pins.find((p) => p.code === code) ?? null);
    this.redraw();
  }

  private resize() {
    const dpr = Math.min(devicePixelRatio || 1, 2.5);
    this.width = this.canvas.clientWidth;
    this.height = this.canvas.clientHeight;
    this.canvas.width = Math.round(this.width * dpr);
    this.canvas.height = Math.round(this.height * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (this.width) this.redraw();
  }

  private get radius() {
    const free = this.height - this.insets.top - this.insets.bottom;
    return Math.max(60, Math.min(this.width * 0.485, free / 2)) * this.zoom;
  }

  private rotateBy(dx: number, dy: number) {
    const k = 57.3 / this.radius;
    const lon = this.center[0] - dx * k;
    this.center = [((((lon + 180) % 360) + 360) % 360) - 180, clamp(this.center[1] + dy * k, -88, 88)];
  }

  private bind() {
    const el = this.canvas;
    const spread = () => {
      const [a, b] = [...this.pointers.values()];
      return Math.hypot(a[0] - b[0], a[1] - b[1]);
    };
    el.addEventListener('pointerdown', (e) => {
      el.setPointerCapture(e.pointerId);
      this.pointers.set(e.pointerId, [e.clientX, e.clientY]);
      this.flight = null;
      this.idle = false;
      this.velocity = [0, 0];
      if (this.pointers.size === 1) this.dragged = 0;
      if (this.pointers.size === 2) {
        this.pinch = spread();
        this.dragged = 99;
      }
      this.moving = true;
    });
    el.addEventListener('pointermove', (e) => {
      const prev = this.pointers.get(e.pointerId);
      if (!prev) return;
      const dx = (e.clientX - prev[0]) / this.pointers.size;
      const dy = (e.clientY - prev[1]) / this.pointers.size;
      this.pointers.set(e.pointerId, [e.clientX, e.clientY]);
      this.dragged += Math.abs(dx) + Math.abs(dy);
      this.rotateBy(dx, dy);
      const now = performance.now();
      const dt = Math.max(now - this.lastMove, 8);
      this.lastMove = now;
      this.velocity = [
        clamp(this.velocity[0] * 0.6 + (dx / dt) * 0.4, -1.2, 1.2),
        clamp(this.velocity[1] * 0.6 + (dy / dt) * 0.4, -0.8, 0.8),
      ];
      if (this.pointers.size === 2) {
        const s = spread();
        if (this.pinch) this.zoom = clamp((this.zoom * s) / this.pinch, MIN_ZOOM, MAX_ZOOM);
        this.pinch = s;
        this.velocity = [0, 0];
      }
      this.redraw();
    });
    const up = (e: PointerEvent) => {
      if (!this.pointers.delete(e.pointerId)) return;
      if (this.pointers.size) return;
      this.moving = false;
      if (e.type === 'pointerup' && this.dragged < 6 && !this.viewOnly) this.pick(e);
      if (performance.now() - this.lastMove > 60 || this.dragged < 6 || this.calm) this.velocity = [0, 0];
      this.redraw();
    };
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    el.addEventListener('wheel', (e) => {
      e.preventDefault();
      this.flight = null;
      this.idle = false;
      this.zoom = clamp(this.zoom * Math.exp(-e.deltaY * 0.002), MIN_ZOOM, MAX_ZOOM);
      this.redraw();
    }, { passive: false });
  }

  private pick(e: PointerEvent) {
    const box = this.canvas.getBoundingClientRect();
    const [x, y] = [e.clientX - box.left, e.clientY - box.top];
    let best: string | null = null;
    let bestDistance = 26;
    for (const p of this.pins) {
      const pos = this.project(at(p));
      if (!pos) continue;
      const d = Math.hypot(pos[0] + 4 - x, pos[1] - 12 - y);
      if (d < bestDistance) [best, bestDistance] = [p.code, d];
    }
    this.select(best === this.selected ? null : best);
  }

  /** Экранные координаты или null, если точка на обратной стороне. */
  private project(p: LonLat): [number, number] | null {
    return geoDistance(p, this.center) < Math.PI / 2 - 0.02 ? this.projection(p) : null;
  }

  private redraw() {
    if (!this.frame) this.frame = requestAnimationFrame((t) => this.tick(t));
  }

  private lastTick = 0;
  private tick(now: number) {
    this.frame = 0;
    const dt = Math.min(now - this.lastTick, 40);
    this.lastTick = now;
    let animating = false;
    if (this.flight) {
      const f = this.flight;
      const t = clamp((now - f.start) / f.ms, 0, 1);
      this.center = geoInterpolate(f.from, f.to)(ease(t)) as LonLat;
      this.zoom = f.zoom0 + (f.zoom1 - f.zoom0) * ease(t);
      if (t >= 1) this.flight = null;
      animating = true;
    } else if (!this.pointers.size && Math.hypot(...this.velocity) > 0.01) {
      this.rotateBy(this.velocity[0] * dt, this.velocity[1] * dt);
      const decay = Math.exp(-dt / 320);
      this.velocity = [this.velocity[0] * decay, this.velocity[1] * decay];
      animating = true;
    } else if (this.idle && !this.pointers.size) {
      this.center = [((this.center[0] + dt * 0.004 + 180) % 360) - 180, this.center[1]];
      animating = true;
    }
    if (this.drawing) {
      if (now > this.drawing.start + this.drawing.ms) this.drawing = null;
      animating = true;
    }
    const started = performance.now();
    this.draw(now, animating || this.moving);
    // На слабых телефонах во время движения рисуем упрощённые берега.
    if (animating || this.moving) {
      const slow = performance.now() - started > 14;
      this.slowFrames = clamp(this.slowFrames + (slow ? 1 : -0.05), 0, 6);
    }
    if (animating) this.redraw();
  }

  private draw(now: number, inMotion: boolean) {
    const { ctx, width, height, projection } = this;
    if (!width) return;
    const cx = width / 2;
    const cy = this.insets.top + (height - this.insets.top - this.insets.bottom) / 2;
    const r = this.radius;
    projection.translate([cx, cy]).scale(r).rotate([-this.center[0], -this.center[1]]);
    const path = geoPath(projection, ctx);
    const world = this.high && !(inMotion && this.slowFrames > 3) ? this.high : this.low;
    ctx.clearRect(0, 0, width, height);

    // Свечение атмосферы
    const halo = ctx.createRadialGradient(cx, cy, r * 0.96, cx, cy, r * 1.16);
    halo.addColorStop(0, 'rgba(70,120,220,.30)');
    halo.addColorStop(1, 'rgba(70,120,220,0)');
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(cx, cy, r * 1.16, 0, 7);
    ctx.fill();

    const ocean = ctx.createRadialGradient(cx - r * 0.25, cy - r * 0.3, r * 0.1, cx, cy, r);
    ocean.addColorStop(0, '#1d2d5c');
    ocean.addColorStop(1, '#111a38');
    ctx.fillStyle = ocean;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, 7);
    ctx.fill();

    ctx.beginPath();
    path(geoGraticule10());
    ctx.strokeStyle = 'rgba(140,170,255,.06)';
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.beginPath();
    path(world.all);
    ctx.fillStyle = '#23332f';
    ctx.fill();
    if (this.visited.size) {
      ctx.beginPath();
      for (const f of world.all.features) if (this.visited.has(String(f.id))) path(f);
      ctx.fillStyle = '#2f5a55';
      ctx.fill();
    }
    ctx.beginPath();
    path(world.borders);
    ctx.strokeStyle = 'rgba(190,215,225,.16)';
    ctx.lineWidth = 0.6;
    ctx.stroke();

    // Затемнение к краю придаёт объём
    const shade = ctx.createRadialGradient(cx - r * 0.2, cy - r * 0.25, r * 0.35, cx, cy, r);
    shade.addColorStop(0, 'rgba(4,8,20,0)');
    shade.addColorStop(1, 'rgba(4,8,20,.6)');
    ctx.fillStyle = shade;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, 7);
    ctx.fill();

    if (this.zoom < 2.4) this.drawContinents();
    this.drawRoutes(now, path);
    this.drawPins();
  }

  private drawContinents() {
    const { ctx } = this;
    ctx.save();
    ctx.font = `600 12px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    if ('letterSpacing' in ctx) ctx.letterSpacing = '2px';
    for (const [name, p] of CONTINENTS) {
      const d = geoDistance(p, this.center);
      if (d > 1.35) continue;
      const pos = this.projection(p)!;
      ctx.fillStyle = `rgba(225,232,245,${0.62 * clamp((1.35 - d) * 3, 0, 1)})`;
      ctx.fillText(name, pos[0], pos[1]);
    }
    ctx.restore();
  }

  private drawRoutes(now: number, path: ReturnType<typeof geoPath>) {
    const { ctx } = this;
    const same = (a: Route, b: Route) =>
      [a.from.code, a.to.code].sort().join() === [b.from.code, b.to.code].sort().join();
    const lines = (planned: boolean, color?: string): MultiLineString => ({
      type: 'MultiLineString',
      coordinates: this.routes
        .filter((x) => x.planned === planned && x.color === color && !(this.drawing && same(x, this.drawing.route)))
        .map((x) => x.line),
    });
    const stroke = (g: MultiLineString, dash: number[], color = this.look.color) => {
      if (!g.coordinates.length) return;
      ctx.beginPath();
      path(g);
      ctx.setLineDash([]);
      ctx.strokeStyle = `rgba(${color},.22)`;
      ctx.lineWidth = 8;
      ctx.stroke();
      ctx.setLineDash(dash);
      ctx.strokeStyle = `rgb(${color})`;
      ctx.lineWidth = 2.6;
      ctx.stroke();
      ctx.setLineDash([]);
    };
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const color of new Set(this.routes.map((x) => x.color))) {
      stroke(lines(false, color), [], color);
      stroke(lines(true, color), [2, 7], color);
    }

    if (this.drawing) {
      const { route, start, ms } = this.drawing;
      const t = ease(clamp((now - start) / ms, 0, 1));
      const point = routePoint(at(route.from), at(route.to));
      const head = point(t);
      if (t > 0) stroke({ type: 'MultiLineString', coordinates: [routeLine(route, t)] }, route.planned ? [2, 7] : []);
      const pos = this.project(head);
      const next = this.projection(point(Math.min(1, t + 0.01)));
      const prev = this.projection(point(Math.max(0, t - 0.01)));
      if (pos && next && prev) this.drawVehicle(pos, Math.atan2(next[1] - prev[1], next[0] - prev[0]));
    }
  }

  private drawVehicle([x, y]: [number, number], angle: number) {
    const { ctx } = this;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    ctx.fillStyle = '#fff';
    if (this.look.icon === 'plane')
      ctx.fill(new Path2D('M12 0c0-1.2-1.4-1.8-2.8-1.8H4L-1.5-10H-4l2.6 8.2h-5L-8.8-4.8H-10.8L-9.2 0-10.8 4.8H-8.8L-6.4 1.8h5L-4 10h2.5L4 1.8h5.2C10.6 1.8 12 1.2 12 0Z'));
    else {
      // Состав: головной вагон с кабиной и два прицепных
      ctx.beginPath();
      ctx.roundRect(1, -4, 14, 8, [2, 6, 6, 2]);
      ctx.roundRect(-12, -4, 11, 8, 2);
      ctx.roundRect(-25, -4, 11, 8, 2);
      ctx.fill();
    }
    ctx.restore();
  }

  private drawPins() {
    const { ctx } = this;
    const visible = this.pins
      .map((p) => ({ p, pos: this.project(at(p)) }))
      .filter((v): v is { p: Place; pos: [number, number] } => v.pos !== null)
      .sort((a, b) => a.pos[1] - b.pos[1]);
    for (const { p, pos: [x, y] } of visible) {
      const s = p.code === this.selected ? 1.3 : 1;
      const [hx, hy] = [x + 6 * s, y - 19 * s];
      ctx.strokeStyle = '#ffd9d6';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(hx, hy);
      ctx.stroke();
      const ball = ctx.createRadialGradient(hx - 2, hy - 2, 0.5, hx, hy, 6 * s);
      ball.addColorStop(0, '#ff9a97');
      ball.addColorStop(1, '#ea4f58');
      ctx.fillStyle = ball;
      ctx.beginPath();
      ctx.arc(hx, hy, 5.5 * s, 0, 7);
      ctx.fill();
    }

    // Названия городов: при приближении все, что помещаются, иначе только выбранный.
    const taken: [number, number, number, number][] = [];
    const ordered = [...visible].sort((a, b) => Number(b.p.code === this.selected) - Number(a.p.code === this.selected));
    ctx.font = `600 13px ${FONT}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    for (const { p, pos: [x, y] } of ordered) {
      if (this.zoom < 1.7 && p.code !== this.selected) continue;
      const w = ctx.measureText(p.name).width;
      const left = x + 18 + w > this.width - 6 ? x - w - 8 : x + 18;
      const box: [number, number, number, number] = [left - 4, y - 28, left + w + 4, y - 8];
      if (taken.some((b) => box[0] < b[2] && box[2] > b[0] && box[1] < b[3] && box[3] > b[1])) continue;
      taken.push(box);
      ctx.strokeStyle = 'rgba(7,11,20,.85)';
      ctx.lineWidth = 4;
      ctx.strokeText(p.name, left, y - 18);
      ctx.fillStyle = '#fff';
      ctx.fillText(p.name, left, y - 18);
    }
  }
}
