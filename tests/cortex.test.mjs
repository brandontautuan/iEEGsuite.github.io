import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { createServer } from "vite";
import Papa from "papaparse";

async function setup(t) {
  const server = await createServer({
    configFile: false,
    server: { middlewareMode: true, ws: false, watch: null },
    optimizeDeps: { noDiscovery: true },
  });
  t.after(() => server.close());
  const { loadCortex, home, quadrant, cameraOrientation, W, H } = await server.ssrLoadModule("/src/lib/cortex.ts");

  // Exercise the real bundled surfaces without a browser or a network request.
  const mesh = await readFile(new URL("../public/cortex/fsaverage6.bin", import.meta.url));
  t.mock.method(globalThis, "fetch", async () => new Response(mesh));
  globalThis.ImageData = class {
    constructor(width, height) {
      this.width = width;
      this.height = height;
      this.data = new Uint8ClampedArray(width * height * 4);
    }
  };
  t.after(() => { delete globalThis.ImageData; });
  const cortex = (await loadCortex())();
  const ctx = { putImageData() {}, beginPath() {}, moveTo() {}, lineTo() {}, stroke() {} };
  return { cortex, ctx, home, quadrant, cameraOrientation, W, H, viewport: await server.ssrLoadModule("/src/lib/brainViewport.ts"),
    wires: await server.ssrLoadModule("/src/lib/depthWires.ts") };
}

async function libraryElectrodes() {
  const read = name => readFile(new URL("../public/" + name, import.meta.url), "utf8");
  const { referenceWidth, referenceHeight } = JSON.parse(await read("brain-regions-v2.json"));
  const point = ([x, y]) => ({ x: x / referenceWidth, y: y / referenceHeight });
  const rows = Papa.parse(await read("anatomy-library-v2.csv"), { header: true, skipEmptyLines: true }).data;
  const si = JSON.parse(await read("superior-inferior-regions-v2.json"));
  return [
    ...rows.map(r => ({ type: "lateral-medial", name: r.ElectrodeName,
      entry: point([r.EntryX, r.EntryY]), target: point([r.TargetX, r.TargetY]) })),
    ...Object.entries(si).map(([name, r]) => ({ type: "superior-inferior", name,
      lateralStart: point(r.lateralStart), lateralEnd: point(r.lateralEnd) })),
  ].map(e => ({ ...e, id: e.name, color: "#128282" }));
}

test("the same entry and target map to the correct hemisphere and orientation in every wire image", async t => {
  const { cortex, W, H, ctx, wires: { resolveWires } } = await setup(t);
  const electrodes = await libraryElectrodes();
  const view = resolveWires(electrodes, 0.45, cortex.locate);
  assert.deepEqual(view.skipped, []);
  assert.equal(view.paths.length, 80);
  const renderer = { ...ctx, save() {}, restore() {}, arc() {}, fill() {} };
  globalThis.document = { createElement: () => ({ getContext: () => renderer, toDataURL: () => "" }) };
  t.after(() => { delete globalThis.document; });
  const images = cortex.wireImages(view);
  const check = (actual, x, y) => assert.ok(Math.hypot(actual.x - x, actual.y - y) < 1e-7);
  for (const e of electrodes) {
    const sign = e.name[0] === "L" ? -1 : 1;
    const side = sign < 0 ? images.left : images.right;
    const path = image => image.paths.find(p => p.name === e.name);
    for (const [field, stored] of [["entry", e.entry ?? e.lateralStart], ["target", e.target ?? e.lateralEnd]]) {
      const p = cortex.project(stored);
      const x = (p.x % 0.5) * W*2, y = (p.y % 0.5) * H*2;
      check(path(side)[field], x, y);
      // Derive the expected world axes from the home tile and its picked depth.
      const depth = cortex.pick(p).depth;
      assert.ok(Number.isFinite(depth));
      const right = sign * (34 + (p.y < 0.5 ? depth : -depth));
      const anterior = sign * (x-W/2) * 64 / (H*0.475);
      check(path(images.front)[field], W/2 - right*H*0.475/65, H/2 + (y-H/2)*64/65);
      check(path(images.top)[field], W/2 + right*H*0.475/90, H/2 - anterior*H*0.475/90);
    }
  }
});

test("each library lead stays attached to its original handles in independently rotated views", async t => {
  const { cortex, ctx, quadrant, wires: { resolveWires } } = await setup(t);
  const electrodes = await libraryElectrodes();
  const { paths } = resolveWires(electrodes, 0.45, cortex.locate);
  const initial = paths.map(wire => cortex.projectLead(wire, true));
  for (let tile = 0; tile < 4; tile++) {
    cortex.draw(ctx, tile, { yaw: 1.4 + tile * 0.57, pitch: 0.23 - tile * 0.33 });
  }
  assert.equal(paths.length, electrodes.length);
  paths.forEach((wire, i) => {
    assert.deepEqual(cortex.projectLead(wire, true), initial[i]);
    const views = cortex.projectLead(wire, false);
    assert.deepEqual(views.map(p => p.tile), [wire.side, wire.side + 2]);
    for (const p of views) {
      assert.equal(quadrant(p.entry), p.tile);
      assert.equal(quadrant(p.target), p.tile);
    }
    const e = electrodes[i];
    for (const [field, stored, copy] of [["entry", e.entry ?? e.lateralStart, "copyEntry"],
      ["target", e.target ?? e.lateralEnd, "copyTarget"]]) {
      const originals = views.filter(p => !p[copy]);
      assert.equal(originals.length, 1);
      const expected = cortex.project(stored);
      const actual = originals[0][field];
      assert.ok(Math.hypot(actual.x - expected.x, actual.y - expected.y) < 1e-10, e.name);
    }
  });
});

test("wire lengths round-trip along the original axis across both hemispheres and folded surfaces", async t => {
  const { cortex, quadrant, wires: { resolveWires } } = await setup(t);
  const electrodes = await libraryElectrodes();
  for (const right of [false, true]) {
    const name = right ? "R1" : "L1";
    electrodes.push({ name, id: name, type: "lateral-medial",
      entry: { x: right ? .78 : .22, y: .22 }, target: { x: right ? .71 : .29, y: .765 } });
  }
  const { paths, skipped } = resolveWires(electrodes, .45, cortex.locate);
  assert.deepEqual(skipped, []);
  const distance = (a, b) => Math.hypot(a.x-b.x, a.y-b.y, a.z-b.z);
  for (const wire of paths) {
    const { entry, target, targetTile, name } = wire;
    const axis = cortex.wireLength(wire);
    assert.ok(axis.min > 0 && axis.min <= axis.value && axis.value <= axis.max, name);
    const stored = axis.at(axis.value * .55);
    assert.equal(quadrant(stored), targetTile, name);
    const shortened = cortex.locate(JSON.parse(JSON.stringify(stored)));
    assert.ok(shortened && distance(entry, shortened) < axis.value, name);
    assert.ok(Math.abs(distance(entry, shortened) + distance(shortened, target) - axis.value) < 1e-8, name);
    const restored = cortex.wireLength({ entry, target: shortened, targetTile });
    assert.ok(distance(cortex.locate(restored.at(axis.value)), target) < 1e-8, name);
    assert.equal(restored.max, axis.max, name);
    for (const length of [-Infinity, NaN, Infinity]) {
      const end = cortex.locate(restored.at(length));
      const expected = length < 0 ? restored.min : length > 0 ? restored.max : restored.value;
      assert.ok(end && Math.abs(distance(entry, end) - expected) < 1e-8, name);
    }
  }
});

test("interior tips follow the cursor at constant depth in a rotated view", async t => {
  const { cortex, ctx, quadrant, wires: { resolveWires } } = await setup(t);
  const { paths } = resolveWires(await libraryElectrodes(), .3, cortex.locate);
  for (const name of ["LFOA", "RFOA", "LFMI", "RTAM"]) {
    const wire = paths.find(w => w.name === name);
    const tile = wire.targetTile;
    const axis = cortex.wireLength(wire);
    const original = axis.at(axis.value / 2);
    assert.equal(cortex.isInterior(original), true, wire.name);
    assert.equal(cortex.isInterior(axis.at(axis.value)), false, wire.name);
    const yaw = .65, pitch = -.32;
    cortex.draw(ctx, tile, { yaw, pitch });
    const p = cortex.project(original);
    const cursor = { x: p.x + .005, y: p.y - .003 };
    const dragged = cortex.dragInterior(original, cursor);
    assert.equal(quadrant(dragged), tile);
    const screen = cortex.project(dragged);
    assert.ok(Math.hypot(screen.x-cursor.x, screen.y-cursor.y) < 1e-9);
    const depth = point => {
      const { x, y, z } = cortex.locate(point);
      return Math.cos(pitch) * ((tile < 2 ? z : -z)*Math.cos(yaw) - x*Math.sin(yaw)) - y*Math.sin(pitch);
    };
    assert.ok(Math.abs(depth(dragged)-depth(original)) < 1e-8);
    assert.equal(cortex.dragInterior(original, { x: 1-p.x, y: p.y }), undefined);
    assert.equal(cortex.dragInterior(original, { x: tile % 2 ? .99 : .01, y: p.y }), undefined);
  }
});

test("schematic lead bands follow the specified count and the closest shaft wins at crossings", async t => {
  const { wires: { compositeWires } } = await setup(t);
  const width = 420, height = 60;
  const image = new ImageData(width, height);
  image.data.fill(255);
  const frame = { image, depth: new Float32Array(width*height).fill(-Infinity) };
  const depth = new Float32Array(width*height);
  const draw = (paths, scale = 5, opacity = 0.45) =>
    compositeWires(frame, paths, opacity, scale, new ImageData(width, height), depth).data;
  const point = (x, y, z) => ({ x: x+0.5, y: y+0.5, z });
  const wire = { color: "#dc3030", entry: point(10, 30, 0), target: point(210, 30, 0) };
  function bands(data, end) {
    let n = 0, metal = false;
    for (let x = 10; x <= end; x++) {
      const i = 4 * (width*30 + x);
      const silver = data[i+2] > data[i];
      if (silver && !metal) n++;
      metal = silver;
    }
    return n;
  }
  assert.equal(bands(draw([wire]), 210), 0);
  for (const contactCount of [1, 6, 8, 16]) {
    const lead = { ...wire, contactCount };
    assert.equal(bands(draw([lead]), 210), contactCount);
    assert.equal(bands(draw([{ ...lead, target: point(410, 30, 0) }], 10), 410), contactCount);
    assert.equal(bands(draw([{ ...lead, target: point(170, 30, -24) }]), 170), contactCount);
  }
  const near = { color: "#3042dc", entry: point(100, 5, 3), target: point(100, 55, 3) };
  const pixel = width*30+100;
  for (const paths of [[wire, near], [near, wire]]) {
    const data = draw(paths);
    assert.ok(data[4*pixel+2] > data[4*pixel]);
    assert.ok(Math.abs(depth[pixel] - 3.9) < 1e-5);
  }
  const endOn = { ...near, entry: point(100, 30, -10), target: point(100, 30, 10) };
  assert.deepEqual(draw([{ ...endOn, contactCount: 8 }]), draw([endOn]));
  assert.ok(Math.abs(depth[pixel] - 10.9) < 1e-5);
  frame.depth.fill(20);
  assert.deepEqual(draw([wire, near], 5, 1), image.data);
  assert.ok(frame.depth.every(z => z === 20) && image.data.every(c => c === 255));
  // At zero cortical opacity, a deeply buried shaft should render exactly
  // like the same wire in free space, including every contact.
  const banded = { ...wire, contactCount: 8 };
  const revealed = draw([banded], 5, 0);
  assert.equal(bands(revealed, 210), 8);
  frame.depth.fill(-Infinity);
  assert.deepEqual(revealed, draw([banded]));
});

test("rotating the left lateral view hides only endpoints blocked by its visible surface", async t => {
  const { cortex, ctx, home } = await setup(t);
  const electrodes = await libraryElectrodes();
  const points = Object.fromEntries(electrodes.flatMap(e => [
    [e.name, e.entry ?? e.lateralStart],
    [e.name + " target", e.target ?? e.lateralEnd],
  ]));
  const hidden = (names, standard = false) => names.filter(name => cortex.isOccluded(points[name], standard));
  const all = Object.keys(points);
  const entries = ["LFMI", "LTAM", "LTMM", "LTPM", "LFOA", "LFOA target"];
  const otherViews = all.filter(name => points[name].x >= 0.5 || points[name].y >= 0.5);
  assert.deepEqual(hidden(all), []);

  // At this angle all six points project inside the silhouette but are
  // behind the visible face. The other three cameras haven't moved.
  const rad = Math.PI/180;
  cortex.draw(ctx, 0, { yaw: 177*rad, pitch: 22.5*rad });
  assert.deepEqual(hidden(entries), entries);
  assert.deepEqual(hidden(otherViews), []);
  assert.deepEqual(hidden(all, true), []);

  // LTPM is on a steep silhouette. The separate LFOA endpoints straddle
  // a fold, so its entry is visible while its target is hidden.
  cortex.draw(ctx, 0, { yaw: 68.25*rad, pitch: 21.75*rad });
  assert.deepEqual(hidden(entries), ["LFMI", "LTMM", "LFOA target"]);
  assert.deepEqual(hidden(otherViews), []);
  cortex.draw(ctx, 0, home);
  assert.deepEqual(hidden(all), []);
});

test("opposite surface picks at the same screen position retain independent visibility", async t => {
  const { cortex, ctx, home, viewport: { fitTile, zoomAt } } = await setup(t);
  for (let tile = 0; tile < 4; tile++) {
    const center = { x: tile % 2 ? 0.75 : 0.25, y: tile < 2 ? 0.25 : 0.75 };
    const near = cortex.pick(center);
    assert.ok(Number.isFinite(near.depth));
    cortex.draw(ctx, tile, { yaw: Math.PI, pitch: 0 });
    const detail = zoomAt(fitTile(tile), 3, { x: 0.5, y: 0.5 });
    cortex.drawFocus(ctx, detail);
    const far = cortex.pick(center, detail);
    assert.ok(Number.isFinite(far.depth) && Math.abs(near.depth - far.depth) > 50);
    assert.equal(cortex.isOccluded(near), true);
    assert.equal(cortex.isOccluded(far), false);
    assert.equal(cortex.isOccluded(near, true), false);
    assert.equal(cortex.isOccluded(far, true), true);
    const background = cortex.pick({ x: center.x - 0.24, y: center.y - 0.24 });
    assert.equal(background.depth, null);
    assert.equal(cortex.isOccluded(background), false, "An unplaced handle must remain editable");
    cortex.draw(ctx, tile, home);
    assert.equal(cortex.isOccluded(near), false);
    assert.equal(cortex.isOccluded(far), true);
  }
});

test("stored depths stay within the local mesh envelope, including picks from the far side", async t => {
  const { cortex, ctx, home } = await setup(t);
  assert.equal(cortex.locate({ x: 0.05, y: 0.01, depth: 0 }), null);
  assert.equal(cortex.locate({ x: "0.25", y: 0.25 }), null);
  for (let q = 0; q < 4; q++) {
    const edge = { x: q % 2 ? 0.93 : 0.07, y: q < 2 ? 0.028 : 0.528 };
    assert.ok(cortex.locate(edge));
    for (const depth of [35, -35, null, NaN]) {
      assert.equal(cortex.locate({ ...edge, depth }), null);
    }
    const center = { x: q % 2 ? 0.75 : 0.25, y: q < 2 ? 0.25 : 0.75 };
    const near = cortex.locate(center);
    cortex.draw(ctx, q, { yaw: Math.PI, pitch: 0 });
    const far = cortex.pick(center);
    cortex.draw(ctx, q, home);
    assert.ok(Math.abs(cortex.locate(far).z - near.z) > 50);
  }
  // On this steep fold the stored depth is just beyond the adjacent pixel's
  // depth, but the rotated view confirms it belongs to the surface.
  cortex.draw(ctx, 0, { yaw: 4.115070449666731, pitch: 1.0995574287564276 });
  const fold = cortex.pick({ x: 0.205126953125, y: 0.39588709677419354 });
  assert.ok(cortex.locate(fold));
});

test("3D picks stay under the pointer at silhouette and pixel boundaries", async t => {
  const { cortex, ctx, home, quadrant, W, H } = await setup(t);
  const xs = [0, 0.075, 0.425, 0.5 - Number.EPSILON, 0.5, 0.575, 0.925, 1];
  for (let i = 0; i < 2*W; i += 7) xs.push((i + 0.5) / (2*W));
  for (const angle of [home, { yaw: 0.7, pitch: -0.3 }, { yaw: Math.PI/2, pitch: Math.PI/4 }, home]) {
    for (let q = 0; q < 4; q++) cortex.draw(ctx, q, angle);
    for (const x of xs) {
      for (const y of [0, 0.1, 0.215, 0.36, 0.5 - Number.EPSILON, 0.5, 0.65, 0.72, 0.84, 1]) {
        const stored = cortex.pick({ x, y });
        const view = cortex.project(stored);
        assert.equal(quadrant(stored), quadrant({ x, y }));
        assert.ok(Math.hypot(2*W*(view.x-x), 2*H*(view.y-y)) < 1e-6, `Marker moved from ${x}, ${y}`);
      }
    }
  }
});

test("focused zoom preserves the cursor anchor and clamps pans and drags to the same tile", async t => {
  const { quadrant, viewport: { fitTile, zoomAt, panBy, toPlan, MAX_ZOOM } } = await setup(t);
  for (let q = 0; q < 4; q++) {
    for (const x of [0, 0.15, 0.5, 0.9, 1]) {
      for (const y of [0, 0.34, 0.7, 1]) {
        const cursor = { x, y };
        const fit = fitTile(q);
        const original = toPlan(fit, cursor);
        const zoomed = zoomAt(fit, 20, cursor);
        const after = toPlan(zoomed, cursor);
        assert.equal(zoomed.zoom, MAX_ZOOM);
        assert.ok(Math.hypot(after.x - original.x, after.y - original.y) < 1e-12);
        for (const d of [-5, 0, 5]) {
          const panned = panBy(zoomed, d, -d);
          assert.equal(quadrant(toPlan(panned, { x: d, y: -d })), q);
          assert.deepEqual(zoomAt(panned, 0.01, cursor), fit);
        }
      }
    }
  }
});

test("zoomed picks match the rendered surface pixels and leave the overview unchanged", async t => {
  const { cortex, ctx, quadrant, W, H, viewport: { fitTile, zoomAt, panBy, toPlan } } = await setup(t);
  let pixels;
  // The real canvas copies pixels immediately. The painter may reuse its scratch buffer.
  ctx.putImageData = image => { pixels = image.data.slice(); };
  for (let q = 0; q < 4; q++) {
    cortex.draw(ctx, q, { yaw: 0.53, pitch: -0.27 });
    const before = pixels;
    for (const zoom of [1, 1.45, 2.72, 4]) {
      const view = panBy(zoomAt(fitTile(q), zoom, { x: 0.4, y: 0.3 }), 0.1, -0.03);
      cortex.drawFocus(ctx, view);
      for (let j = 0; j < H; j += 13) {
        for (let i = 0; i < W; i += 17) {
          const p = toPlan(view, { x: (i + 0.75) / W, y: (j + 0.8) / H });
          const stored = cortex.pick(p, view);
          const projected = cortex.project(stored);
          assert.equal(quadrant(stored), q);
          assert.equal(Number.isFinite(stored.depth), pixels[4 * (j * W + i) + 2] !== 255);
          assert.equal(cortex.locate(stored) !== null, Number.isFinite(stored.depth));
          assert.equal(cortex.isOccluded(stored, false, view), false, "The point under the pointer must stay editable");
          assert.ok(Math.hypot((p.x - projected.x)*2*W, (p.y - projected.y)*2*H) * zoom < 1e-6);
        }
      }
    }
    cortex.drawFocus(ctx, fitTile(q));
    assert.deepEqual(pixels, before);
  }
});

test("camera labels track the actual hemisphere, visible face and mirrored edges", async t => {
  const { cameraOrientation } = await setup(t);
  for (let tile = 0; tile < 4; tile++) {
    const side = tile % 2 ? "Right " : "Left ";
    const camera = (yaw, pitch = 0) => cameraOrientation(tile, { yaw, pitch });
    const base = camera(0);
    assert.equal(base.name, side + (tile < 2 ? "Lateral" : "Medial"));
    assert.equal(base.turned, false);
    assert.deepEqual(camera(2*Math.PI), base);
    const opposite = camera(Math.PI);
    assert.equal(opposite.name, side + (tile < 2 ? "Medial" : "Lateral"));
    assert.equal(opposite.left, base.right);
    assert.equal(opposite.right, base.left);
    assert.equal(camera(Math.PI/2).name, side + (tile % 2 ? "Posterior" : "Anterior"));
    assert.equal(camera(-Math.PI/2).name, side + (tile % 2 ? "Anterior" : "Posterior"));
    assert.equal(camera(0.4, 0.25).name, side + "Oblique");
    assert.equal(camera(0, Math.PI/2).name, side + "Superior");
    assert.equal(camera(0, -Math.PI/2).name, side + "Inferior");
    assert.equal(camera(0, Math.PI/2).top, tile < 2 ? "Med" : "Lat");
  }
});

test("red guides stay on the same three reference planes as each hemisphere rotates, zooms and pans", async t => {
  const { cortex, ctx, home, W, H, viewport: { fitTile, zoomAt, panBy, toPlan } } = await setup(t);
  let pixels;
  ctx.putImageData = image => { pixels = image.data.slice(); };
  const standard = [];
  function* guides(data) {
    for (let i = 0; i < W*H; i++) {
      const channel = i*4;
      if (data[channel] - Math.max(data[channel + 1], data[channel + 2]) >= 30) yield i;
    }
  }
  function check(view) {
    const side = view.tile % 2 ? 1 : -1;
    const counts = [0, 0, 0];
    for (const i of guides(pixels)) {
      const x = (i % W + 0.5) / W, y = (Math.floor(i / W) + 0.5) / H;
      // Use exactly the point a user could pick at this pixel, including self-occlusion.
      const hit = cortex.locate(cortex.pick(toPlan(view, { x, y }), view));
      assert.ok(hit, "Guide leaked onto the background");
      const anterior = side * hit.x - 17.6, superior = 15.4 - hit.y;
      const distances = [Math.abs(anterior - 4), Math.abs(anterior + 42), Math.abs(superior + 1)];
      const nearest = Math.min(...distances);
      assert.ok(nearest < 0.5, `Guide drifted ${nearest} template units on tile ${view.tile}`);
      counts[distances.indexOf(nearest)]++;
    }
    assert.ok(counts.every(n => n > 100), `Missing guide on tile ${view.tile}: ${counts}`);
  }
  for (let tile = 0; tile < 4; tile++) {
    const fit = fitTile(tile);
    cortex.draw(ctx, tile, home);
    check(fit);
    standard.push(pixels);
    cortex.draw(ctx, tile, { yaw: tile % 2 ? 0.63 : -0.63, pitch: tile < 2 ? 0.24 : -0.24 });
    check(fit);
    const detail = panBy(zoomAt(fit, 1.6, { x: 0.53, y: 0.47 }), 0.04, -0.03);
    cortex.drawFocus(ctx, detail);
    check(detail);
  }

  // The standard export must still show the original guides after live rotations.
  const frames = [];
  ctx.putImageData = (image, x, y) => { frames[x/W + y/H*2] = image.data.slice(); };
  globalThis.document = { createElement: () => ({ getContext: () => ctx, toDataURL: () => "" }) };
  t.after(() => { delete globalThis.document; });
  cortex.standardCanvas();
  assert.deepEqual(frames, standard);

  // Showing the guides must not bake them into the fixed wire-slide surfaces.
  Object.assign(ctx, { save() {}, restore() {}, translate() {}, rect() {}, clip() {} });
  ctx.putImageData = image => { pixels = image.data.slice(); };
  const wires = { paths: [], opacity: 0.45, skipped: [] };
  cortex.setWires(ctx, wires);
  cortex.drawFocus(ctx, fitTile(3));
  check(fitTile(3));
  ctx.putImageData = image => assert.ok(guides(image.data).next().done);
  cortex.wireImages(wires);
});
