import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { posix } from "node:path";
import { test, before, after } from "node:test";
import JSZip from "jszip";
import { chromium, webkit } from "playwright-core";
import { createServer } from "vite";

let server, browser, url;
before(async () => {
  url = process.env.PLANNER_TEST_URL;
  if (!url) {
    server = await createServer({ server: { host: "127.0.0.1", port: 0 } });
    await server.listen();
    url = server.resolvedUrls.local[0];
  }
  assert.ok(["localhost", "127.0.0.1", "[::1]"].includes(new URL(url).hostname));
  const chromeOptions = process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : { channel: "chrome" };
  browser = process.env.PLANNER_BROWSER === "webkit" ? await webkit.launch() : await chromium.launch(chromeOptions);
});
after(async () => {
  await browser?.close();
  await server?.close();
});

const views = ["Front view", "Side views", "Top view"];
const hash = bytes => createHash("sha256").update(bytes).digest("hex");
// Check the actual line geometry in the saved file, including PowerPoint's
// vertical flip. Touching at a common endpoint is not a crossing.
function checkLeaders(xml, title) {
  const lines = [...xml.matchAll(/<p:sp>.*?<\/p:sp>/gs)]
    .map(([s]) => s).filter(s => s.includes('prst="line"') && s.includes("<a:alpha "))
    .map(s => {
      const [, x, y, w, h] = s.match(/<a:off x="(-?\d+)" y="(-?\d+)"\/><a:ext cx="(\d+)" cy="(\d+)"\/>/).map(Number);
      const flip = s.includes('flipV="1"');
      return [[x, flip ? y + h : y], [x + w, flip ? y : y + h]];
    });
  const orient = ([x,y], [u,v], [a,b]) => (u-x)*(b-y) - (v-y)*(a-x);
  for (const [a,b] of lines) for (const [c,d] of lines) {
    assert.ok(orient(a,b,c)*orient(a,b,d) >= 0 || orient(c,d,a)*orient(c,d,b) >= 0, title + " has crossed leaders");
  }
  return lines.length;
}

async function readDeck(data) {
  const zip = await JSZip.loadAsync(data, { checkCRC32: true });
  const slides = zip.file(/^ppt\/slides\/slide\d+\.xml$/).sort((a,b) => a.name.localeCompare(b.name, "en", { numeric: true }));
  return Promise.all(slides.map(async file => {
    const xml = await file.async("string");
    const texts = [...xml.matchAll(/<a:t>([^<]*)<\/a:t>/g)].map(m => m[1]);
    const images = [];
    if (xml.includes("<p:pic>")) {
      const rels = await zip.file("ppt/slides/_rels/" + posix.basename(file.name) + ".rels").async("string");
      for (const [, id] of xml.matchAll(/<a:blip\b[^>]*r:embed="([^"]+)"/g)) {
        const link = rels.match(/<Relationship\b[^>]*>/g).find(s => s.includes('Id="' + id + '"'));
        const media = zip.file(posix.join("ppt/slides", link.match(/Target="([^"]+)"/)[1]));
        const bytes = await media.async("nodebuffer");
        if (!images.length || views.includes(texts[0])) assert.ok(bytes.length > 10000);
        images.push(hash(bytes));
      }
    }
    if (views.includes(texts[0])) assert.equal(images.length, texts[0] === "Side views" ? 2 : 1);
    // Backgrounds can be correct even when editable markers still use a rotated camera.
    const geometry = hash((xml.match(/<a:xfrm\b[^>]*>.*?<\/a:xfrm>/gs) ?? []).join(""));
    const leaders = views.includes(texts[0]) ? checkLeaders(xml, texts[0]) : 0;
    return { title: texts[0], texts, images, geometry, table: xml.includes("<a:tbl>"), leaders };
  }));
}

// Compare jsPDF's image streams independently of creation timestamps and document IDs.
function readPdf(bytes) {
  const pdf = bytes.toString("latin1");
  const images = [];
  for (const m of pdf.matchAll(/\/Subtype \/Image.*?\/ColorSpace \/(Device\w+).*?\/Length (\d+)\s*>>\s*stream\r?\n/gs)) {
    if (m[1] !== "DeviceRGB") continue;
    const start = m.index + m[0].length;
    images.push(hash(bytes.subarray(start, start + Number(m[2]))));
  }
  return { pages: pdf.match(/\/Type \/Page\b/g).length, images };
}

async function app(t) {
  const page = await browser.newPage({ viewport: { width: 1360, height: 900 } });
  const errors = [];
  page.setDefaultTimeout(8000);
  page.setDefaultNavigationTimeout(15000);
  page.on("pageerror", e => errors.push(e.message));
  page.on("request", request => {
    const resource = new URL(request.url());
    if (/^https?:/.test(resource.protocol) && resource.origin !== new URL(url).origin) {
      errors.push("Unexpected external request to " + resource.origin);
    }
  });
  t.after(async () => { await page.close(); assert.deepEqual(errors, []); });
  const click = name => page.getByRole("button", { name, exact: true }).click();
  const download = async name => {
    const [file] = await Promise.all([page.waitForEvent("download"), click(name)]);
    return readFile(await file.path());
  };
  const add = async names => {
    await click("+ Add Electrode");
    if (!names) await page.getByTitle("Select all visible").check();
    else for (const name of names) {
      await page.getByPlaceholder("Filter by target, entry, or code").fill(name);
      await page.locator("div.mono").getByText(name, { exact: true }).locator("../..").click();
    }
    await click("Add Selected (" + (names?.length ?? 80) + ")");
  };
  const ready = () => page.waitForSelector(".brain-hints");
  const importPlan = async plan => {
    await page.goto(url);
    await page.locator('input[accept*=".ieegmap"]').setInputFiles({
      name: "test.ieegmap", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(plan)),
    });
    await ready();
  };
  await page.goto(url);
  await click("New Plan");
  await ready();
  return {
    page, click, add, ready, download, importPlan,
    deck: async () => readDeck(await download("Export PPTX")),
    save: async () => JSON.parse(await download("Save .ieegmap")),
  };
}

test("general markers shorten and extend in 3D and keep the edited tip through export and import", async t => {
  const { page, click, save, importPlan, download, deck } = await app(t);
  await page.setViewportSize({ width: 1080, height: 768 });
  const marker = async () => {
    await click("+ Add Electrode");
    await click("General marker");
  };
  await marker();
  const name = page.getByLabel("Marker name", { exact: true });
  assert.equal(await name.inputValue(), "L1");
  await click("Add marker");
  const length = page.getByRole("slider", { name: "Model length for L1", exact: true });
  const initial = await length.inputValue();
  const first = (await save()).electrodes[0];
  assert.equal(first.targetName, "");
  assert.equal(await page.getByRole("button", { name: "Show wires" }).getAttribute("aria-pressed"), "true");
  const r = await length.boundingBox();
  const move = x => page.mouse.move(r.x + x*r.width, r.y + r.height/2, { steps: 6 });
  await move(.55);
  await page.mouse.down();
  await move(.3);
  await page.mouse.up();
  const short = await length.inputValue();
  assert.ok(+short < +initial);
  await click("↶ Undo");
  assert.equal(await length.inputValue(), initial);
  await click("↷ Redo");
  assert.equal(await length.inputValue(), short);
  await length.fill("48");
  const edited = await save();
  assert.equal(await length.inputValue(), "48");
  assert.deepEqual(edited.electrodes[0].entry, first.entry);
  assert.notDeepEqual(edited.electrodes[0].target, first.target);
  await click("Current angle");
  const png = hash(await download("Export PNG"));
  assert.deepEqual((await deck())[0].images, [png]);
  await importPlan(edited);
  await click("Options for L1");
  assert.equal(await length.inputValue(), "48");
  assert.deepEqual((await save()).electrodes, edited.electrodes);
  await marker();
  assert.equal(await name.inputValue(), "L2");
  await page.getByLabel("Side", { exact: true }).selectOption("R");
  assert.equal(await name.inputValue(), "R1");
  await name.fill("l1");
  assert.ok(await page.getByRole("button", { name: "Add marker" }).isDisabled());
  await name.fill("Rtest");
  await click("Add marker");
  const other = (await save()).electrodes[1];
  assert.equal(other.name, "RTEST");
  assert.ok(other.entry.x > .5 && other.target.x > .5);
});

test("length changes keep both types of library entry fixed and survive reload", async t => {
  const { page, add, click, save, ready } = await app(t);
  await add(["LTAM", "LFOA"]);
  const original = await save();
  for (const e of original.electrodes) {
    await click("Options for " + e.name);
    const length = page.getByRole("slider", { name: "Model length for " + e.name });
    const to = Math.round(Number(await length.inputValue()) * .6);
    await length.fill(String(to));
    assert.equal(await length.inputValue(), String(to));
    await click("Options for " + e.name);
  }
  const edited = await save();
  for (const [i,e] of edited.electrodes.entries()) {
    const before = original.electrodes[i];
    assert.deepEqual(e.entry ?? e.lateralStart, before.entry ?? before.lateralStart);
    assert.ok(Number.isFinite((e.target ?? e.lateralEnd).depth));
  }
  await page.reload();
  await ready();
  assert.deepEqual((await save()).electrodes, edited.electrodes);
});

test("dragging brain opacity reveals the shafts without moving electrodes or leaving floating guides", async t => {
  const { page, add, click, save, download } = await app(t);
  await page.setViewportSize({ width: 1080, height: 768 });
  const slider = page.getByRole("slider", { name: "Brain opacity" });
  const toggle = page.getByRole("button", { name: "Show wires" });
  assert.equal(await slider.inputValue(), "100");
  await add(["LFPS", "LFPM"]);
  const original = (await save()).electrodes;
  const overview = page.locator("[data-overview]");
  const box = await overview.boundingBox();
  const track = await slider.boundingBox();
  const y = track.y + track.height / 2;
  await page.mouse.move(track.x + track.width - 7, y);
  await page.mouse.down();
  await page.mouse.move(track.x + track.width * .32, y, { steps: 8 });
  await page.mouse.up();
  const partial = await slider.inputValue();
  assert.ok(+partial > 15 && +partial < 45);
  assert.equal(await toggle.getAttribute("aria-pressed"), "true");
  assert.deepEqual(await overview.boundingBox(), box);
  await click("Show wires");
  assert.equal(await slider.inputValue(), "100");
  await click("Show wires");
  assert.equal(await slider.inputValue(), partial);
  await slider.press("Home");
  assert.equal(await slider.inputValue(), "0");
  const counts = await overview.locator("canvas").evaluate(c => {
    const ctx = c.getContext("2d");
    return [0, 1, 2, 3].map(tile => {
      const pixels = ctx.getImageData((tile % 2)*c.width/2, (tile >> 1)*c.height/2, c.width/2, c.height/2).data;
      return pixels.reduce((n, v) => n + (v !== 255), 0);
    });
  });
  // Both empty right views must be white. Each left view still has two wires.
  assert.ok(counts[0] > 100 && counts[2] > 100);
  assert.equal(counts[1] + counts[3], 0);
  assert.equal(await overview.locator("[data-target]").count(), 4);
  await page.mouse.click(box.x + box.width * .18, box.y + box.height * .22);
  await click("Zoom in");
  await click("Current angle");
  const png = async () => hash(await download("Export PNG"));
  const wiresOnly = await png();
  await slider.press("End");
  assert.equal(await toggle.getAttribute("aria-pressed"), "false");
  assert.notEqual(await png(), wiresOnly);
  await slider.press("Home");
  assert.equal(await png(), wiresOnly);
  assert.deepEqual((await save()).electrodes, original);
});

test("fixed cameras export the same paths while rotating, zooming and after reimport", async t => {
  const { page, add, click, ready, download, deck, save } = await app(t);
  const names = ["LFMI", "LTAM", "RAI", "RTMM"];
  await add(names);
  await page.keyboard.press("Escape");
  const baseline = await save();
  const canvas = page.locator("[data-overview] canvas");
  const pixels = () => canvas.evaluate(c => c.toDataURL().split(",")[1]).then(data => hash(Buffer.from(data, "base64")));
  const ordinary = await pixels();
  await click("Show wires");
  const slider = page.getByRole("slider", { name: "Brain opacity" });
  await slider.fill("35");
  const translucent = await pixels();
  assert.notEqual(ordinary, translucent);
  await slider.fill("85");
  assert.notEqual(await pixels(), translucent);
  await slider.fill("35");
  assert.equal(await pixels(), translucent);
  const slides = await deck();
  assert.deepEqual(slides.map(s => s.title), ["Both Hemispheres", "Left Hemisphere", "Right Hemisphere", ...views, "Notes"]);
  assert.deepEqual(slides[0].images, [translucent]);
  await page.locator('[data-overview] [data-entry="handle"]').first().click();
  assert.notEqual(await pixels(), translucent, "Selecting an electrode should emphasize its wire");
  assert.deepEqual(await deck(), slides, "Standard exports should ignore selection");
  await page.keyboard.press("Escape");
  assert.equal(await pixels(), translucent);
  const fixed = slides.slice(3, 6);
  assert.equal(new Set(fixed.flatMap(s => s.images)).size, 4);
  for (const s of fixed) {
    assert.ok(s.texts.includes("Brain opacity 35%"));
    assert.deepEqual(s.texts.filter(n => names.includes(n)).sort(), names);
  }
  const box = await canvas.boundingBox();
  const x = box.x + box.width * 0.24, y = box.y + box.height * 0.16;
  await page.mouse.click(x, y);
  await page.getByTitle("Back to all views (Esc)").waitFor();
  await page.mouse.move(x + 100, y + 70);
  await page.mouse.down();
  await page.mouse.move(x + 238, y + 104, { steps: 5 });
  await page.mouse.up();
  await page.mouse.wheel(0, -200);
  await page.waitForFunction(() => parseInt(document.querySelector(".brain-controls span")?.textContent) > 100);
  assert.notEqual(await pixels(), translucent);
  assert.deepEqual(await deck(), slides);
  assert.deepEqual((await save()).electrodes, baseline.electrodes);
  await page.keyboard.press("Escape");
  await click("Show wires");
  assert.equal((await deck()).length, 4);
  const file = await download("Save .ieegmap");
  await page.goto(url);
  await page.locator('input[accept*=".ieegmap"]').setInputFiles({ name: "demo.ieegmap", mimeType: "application/json", buffer: file });
  await ready();
  await click("Show wires");
  await slider.fill("35");
  assert.equal(await pixels(), translucent);
  assert.deepEqual((await save()).electrodes, baseline.electrodes);
});

test("schematic contacts survive mirroring and reimport, and the populated current slide matches its PNG", async t => {
  const { page, add, click, save, importPlan, download, deck } = await app(t);
  await add(["LFMI"]);
  await click("Show wires");
  const canvas = page.locator("[data-overview] canvas");
  const pixels = () => canvas.evaluate(c => c.toDataURL()).then(hash);
  const plain = await pixels();
  await click("Options for LFMI");
  const contacts = page.getByLabel(/Schematic contacts/);
  assert.equal(await contacts.inputValue(), "");
  await contacts.fill("8");
  await contacts.blur();
  const banded = await pixels();
  assert.notEqual(banded, plain, "Setting the count did not change the shaft");
  await contacts.fill("");
  await contacts.blur();
  assert.equal(await pixels(), plain);
  await click("↶ Undo");
  assert.equal(await pixels(), banded);
  await click("Mirror R/L");
  const plan = await save();
  assert.deepEqual(plan.electrodes.map(e => [e.name, e.contactCount]), [["LFMI", 8], ["RFMI", 8]]);
  await page.keyboard.press("Escape");
  const mirrored = await pixels();
  await importPlan(plan);
  await click("Show wires");
  assert.deepEqual((await save()).electrodes, plan.electrodes);
  assert.equal(await pixels(), mirrored);
  const fixed = await deck();
  assert.deepEqual(fixed.slice(3, 6).map(s => s.title), views);
  for (const slide of fixed.slice(3, 6)) assert.match(slide.texts.join(" "), /Schematic leads and contacts/);

  const { x, y, width, height } = await canvas.boundingBox();
  await page.mouse.click(x + width * 0.2, y + height * 0.15);
  await page.getByTitle("Back to all views (Esc)").waitFor();
  await page.mouse.move(x + width * 0.25, y + height * 0.22);
  await page.mouse.down();
  await page.mouse.move(x + width * 0.47, y + height * 0.3, { steps: 4 });
  await page.mouse.up();
  await click("Zoom in");
  await click("Current angle");
  const png = await download("Export PNG");
  const slides = await deck();
  const current = slides.find(s => s.title === "Current view");
  assert.match(current.texts.join(" "), /Left Oblique.*125%/);
  assert.deepEqual(current.images, [hash(png)]);
  assert.deepEqual(slides.filter(s => s !== current), fixed);
  await click("Show Names");
  assert.notEqual(hash(await download("Export PNG")), hash(png), "Focused PNG lost the lead label");
});

test("both kinds of depth lead keep connected, read-only projections through a half turn", async t => {
  const { page, add, click, save } = await app(t);
  await add(["LFMI", "LFOA"]);
  const original = await save();
  await page.keyboard.press("Escape");
  const svg = page.locator("[data-overview] svg");
  const markers = () => svg.evaluate(root => ({
    entries: root.querySelectorAll('[data-entry="handle"]').length,
    targets: root.querySelectorAll('[data-target="handle"]').length,
    copies: root.querySelectorAll('[data-entry="reference"], [data-target="reference"]').length,
    names: [...root.querySelectorAll("text")].map(el => el.textContent).filter(n => /^L(FMI|FOA)$/.test(n)).sort(),
    paths: root.querySelectorAll("line[stroke-dasharray]").length,
  }));
  const lead = svg.locator("[data-electrode]").filter({ hasText: "LFOA" });
  const opacity = () => lead.locator("line[stroke-dasharray]").first().evaluate(line => Number(getComputedStyle(line).strokeOpacity));
  const home = { entries: 2, targets: 2, copies: 4, names: ["LFMI", "LFMI", "LFOA", "LFOA"], paths: 4 };
  assert.deepEqual(await markers(), home);
  const faint = await opacity();
  assert.ok(faint > 0 && faint < 1, "Unselected connector should be faint but visible");
  await lead.locator('[data-entry="handle"]').click();
  const box = await svg.boundingBox();
  const x = box.x + box.width * 0.15, y = box.y + box.height * 0.12;
  await page.mouse.move(x, y);
  assert.deepEqual(await markers(), home);
  assert.ok(await opacity() > faint, "Selecting LFOA should strengthen its connector");
  for (const yaw of [90, 87]) {
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + box.width * yaw/360, y + box.width * 11/360, { steps: 4 });
    await page.mouse.up();
  }
  // Three handles are now behind the cortex. All eight projections remain.
  const turned = { ...home, entries: 0, targets: 1, copies: 7 };
  assert.deepEqual(await markers(), turned);
  assert.match(await page.locator(".brain-key").textContent(), /Entry.*Target.*read-only/);
  assert.equal(await lead.locator('[data-target="reference"]').count(), 2);
  await page.keyboard.press("ArrowRight");
  assert.deepEqual((await save()).electrodes, original.electrodes);
  await click("Show wires");
  assert.deepEqual(await markers(), { ...home, paths: 0 });
  await click("Show wires");
  assert.deepEqual(await markers(), turned);
  await page.mouse.click(x, y);
  await click("Reset");
  await click("← All views");
  assert.deepEqual(await markers(), home);
  await click("↶ Undo");
  assert.equal((await save()).electrodes.length, 0, "A hidden nudge created an empty undo step");
});

test("scrolling over an X and dragging from a projected X keeps both views aligned", async t => {
  const { page, add, click, save } = await app(t);
  await add(["LFMI", "LFOA"]);
  const original = await save();
  const box = await page.locator("[data-overview] canvas").boundingBox();
  await page.mouse.click(box.x + box.width * 0.22, box.y + box.height * 0.15);
  const svg = page.locator(".brain-layer:not([data-overview]) svg");
  const read = () => svg.evaluate(root => [...root.querySelectorAll("[data-electrode]")].map(group => {
    const entries = [...group.querySelectorAll("[data-entry]")].map(dot => [dot.cx.baseVal.value, dot.cy.baseVal.value]);
    const targets = [...group.querySelectorAll("[data-target]")].map(x => {
      const arm = x.querySelector("line");
      const center = ["x", "y"].map(axis => (arm[axis+"1"].baseVal.value + arm[axis+"2"].baseVal.value) / 2);
      const { x: left, y: top } = new DOMPoint(...center).matrixTransform(x.getScreenCTM());
      return { center, left, top, visible: x.getBBox().width > 0 && Number(getComputedStyle(x).opacity) > 0.5 };
    });
    const lines = [...group.querySelectorAll("line[stroke-dasharray]")].map(line =>
      [line.x1.baseVal.value, line.y1.baseVal.value, line.x2.baseVal.value, line.y2.baseVal.value]);
    return { entries, targets, lines };
  }));
  const check = async () => {
    const data = await read();
    assert.equal(data.length, 2);
    for (const { entries, targets, lines } of data) {
      assert.equal(entries.length, 2);
      assert.equal(targets.length, 2);
      assert.equal(lines.length, 2);
      for (const [x, y, u, v] of lines) {
        assert.ok(entries.some(([a,b]) => Math.hypot(a-x,b-y) < 0.001));
        assert.ok(targets.some(({ center:[a,b], visible }) => visible && Math.hypot(a-u,b-v) < 0.001));
        assert.equal(y < rootMid, v < rootMid, "A guide crossed between tiles");
      }
    }
    return data;
  };
  const rootMid = await svg.evaluate(root => root.viewBox.baseVal.height);
  const lfmi = original.electrodes.findIndex(e => e.name === "LFMI");
  const upperX = data => data[lfmi].targets.find(t => t.center[1] < rootMid);
  const start = await check();
  const wheel = async delta => {
    const { left, top } = upperX(await check());
    await page.mouse.move(left, top);
    const zoom = await page.locator(".brain-controls span").innerText();
    await page.mouse.wheel(0, delta);
    await page.waitForFunction(before => document.querySelector(".brain-controls span").textContent !== before, zoom);
    const after = upperX(await check());
    assert.ok(Math.hypot(after.left-left, after.top-top) < 2, "Zoom lost the X under the cursor");
  };
  for (const delta of [-200, -220, -240, 240, 220, 200]) await wheel(delta);
  const { left, top } = upperX(await check());
  // A reference marker must let the orbit gesture through without moving a lead.
  await page.mouse.move(left, top);
  await page.mouse.down();
  for (let i = 1; i <= 8; i++) {
    await page.mouse.move(left + i*22, top + i*5);
    await check();
  }
  await page.mouse.up();
  const rotated = await check();
  assert.notDeepEqual(upperX(rotated).center, upperX(start).center);
  assert.deepEqual(rotated[lfmi].lines[1], start[lfmi].lines[1]);
  await wheel(-160);
  const opaque = await check();
  await click("Show wires");
  // The opacity control can wrap the toolbar. Compare in brain coordinates.
  const wired = await read();
  const positions = data => data.map(({ entries, targets }) => [entries, targets.map(t => t.center)]);
  assert.deepEqual(positions(wired), positions(opaque));
  assert.ok(wired.every(g => !g.lines.length && g.targets.every(t => t.visible)));
  const anchor = upperX(wired);
  await page.mouse.move(anchor.left, anchor.top);
  await page.mouse.wheel(0, -160);
  await page.waitForFunction(() => parseInt(document.querySelector(".brain-controls span").textContent) > 200);
  const wireX = upperX(await read());
  assert.ok(wireX.visible && Math.hypot(wireX.left-anchor.left, wireX.top-anchor.top) < 2);
  await click("Show wires");
  await check();
  await click("Reset");
  assert.deepEqual(await check(), start);
  assert.deepEqual((await save()).electrodes, original.electrodes);
});

test("dragging either endpoint moves the translucent guide and exports the same connection", async t => {
  const { page, add, click, download } = await app(t);
  await add(["LFOA"]);
  await page.keyboard.press("Escape");
  const canvas = page.locator("[data-overview] canvas");
  const box = await canvas.boundingBox();
  await page.mouse.click(box.x + box.width * 0.25, box.y + box.height * 0.25);
  const svg = page.locator(".brain-layer:not([data-overview]) svg");
  await svg.waitFor();
  await page.mouse.move(box.x + box.width * 0.25, box.y + box.height * 0.48);
  await page.mouse.wheel(0, -110);
  await page.waitForFunction(() => parseInt(document.querySelector(".brain-controls span")?.textContent) > 100);
  const line = svg.locator("line[stroke-dasharray]").first();
  const endpoints = () => line.evaluate(el => {
    const position = (x,y) => {
      const p = new DOMPoint(x,y).matrixTransform(el.getScreenCTM());
      return [p.x, p.y];
    };
    return [position(el.x1.baseVal.value, el.y1.baseVal.value), position(el.x2.baseVal.value, el.y2.baseVal.value)];
  });
  for (const [index, dx, dy] of [[0, 25, 12], [1, 28, -16]]) {
    const before = await endpoints();
    const [x, y] = before[index];
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x+dx, y+dy, { steps: 6 });
    await page.mouse.up();
    const after = await endpoints();
    assert.ok(Math.hypot(after[index][0]-x-dx, after[index][1]-y-dy) < 2);
    assert.deepEqual(after[1-index], before[1-index]);
  }
  await page.keyboard.press("Escape");
  const pptx = await JSZip.loadAsync(await download("Export PPTX"));
  for (const n of [1, 2, 3]) {
    const xml = await pptx.file("ppt/slides/slide" + n + ".xml").async("string");
    const dashed = [...xml.matchAll(/<p:sp>.*?<\/p:sp>/gs)].filter(([shape]) => shape.includes('prstDash val="dash"'));
    assert.equal(dashed.length, n === 3 ? 0 : 2);
    if (dashed.length) assert.match(dashed[0][0], /<a:alpha val="50000"/);
  }
  await click("Options for LFOA");
  await page.getByRole("checkbox", { name: "Show target and wire" }).uncheck();
  assert.equal(await page.locator("[data-overview] line[stroke-dasharray]").count(), 0);
  await click("↶ Undo");
  assert.equal(await page.locator("[data-overview] line[stroke-dasharray]").count(), 2);
});

test("camera labels follow the lower-right brain in the overview, focus and exported slide", async t => {
  const { page, click, deck, download } = await app(t);
  const overview = page.locator("[data-overview]");
  const labels = () => overview.locator("svg text").allTextContents();
  const home = ["Left Lateral", "Right Lateral", "Left Medial", "Right Medial"];
  assert.deepEqual(await labels(), home);
  const standard = hash(await download("Export PNG"));
  const r = await overview.locator("canvas").boundingBox();
  const x = r.x + 0.6*r.width, y = r.y + 0.68*r.height;
  const turn = async degrees => {
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + r.width * degrees/360, y, { steps: 4 });
    await page.mouse.up();
  };
  await turn(45);
  await overview.getByText("Right Oblique", { exact: true }).waitFor();
  await turn(45);
  await overview.getByText("Right Posterior", { exact: true }).waitFor();
  assert.deepEqual(await labels(), [...home.slice(0, 3), "Right Posterior", "Lat", "Med", "Sup", "Inf"]);
  await turn(90);
  await overview.getByText("Ant", { exact: true }).waitFor();
  assert.deepEqual(await labels(), [...home.slice(0, 3), "Right Lateral", "Ant", "Post", "Sup", "Inf"]);
  await page.mouse.click(x, y);
  const title = page.locator(".brain-controls strong");
  assert.equal(await title.textContent(), "Right Lateral");
  assert.equal(hash(await download("Export PNG")), standard);
  await click("Current angle");
  const slide = (await deck()).find(s => s.title === "Current view");
  assert.match(slide.texts.join(" "), /Right Lateral/);
  await click("Reset");
  assert.equal(await title.textContent(), "Right Medial");
  await click("← All views");
  assert.deepEqual(await labels(), home);
  assert.equal(hash(await download("Export PNG")), standard);
});

test("standard exports stay fixed and current view captures just the rotated, zoomed and panned brain", async t => {
  const { page, add, click, download, deck } = await app(t);
  const option = page.getByRole("button", { name: "Current angle" });
  assert.equal(await option.getAttribute("aria-pressed"), "false");
  // Keep the focused left tile free of markers so only the orientation
  // labels should differ between the PNG and the raw brain canvas.
  await add(["RTAM"]);
  await click("Show wires");
  const png = await download("Export PNG");
  assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [3072, 1860]);
  const pdf = readPdf(await download("Export PDF"));
  assert.equal(pdf.pages, 3);
  assert.equal(pdf.images.length, 1);
  const slides = await deck();
  const overview = page.locator("[data-overview] canvas");
  const r = await overview.boundingBox();
  const x = r.x + r.width/2, y = r.y + r.height/2;
  await page.mouse.click(r.x + r.width/4, r.y + r.height/4);
  const detail = page.locator(".brain-layer:not([data-overview]) canvas");
  const camera = () => detail.evaluate(c => c.toDataURL()).then(hash);
  const drag = async (dx,dy) => {
    await page.mouse.move(x,y);
    await page.mouse.down();
    await page.mouse.move(x + dx, y + dy, {steps: 4});
    await page.mouse.up();
  };
  await drag(115, 55);
  await click("Zoom in");
  await click("Zoom in");
  const zoomed = await camera();
  await page.keyboard.down("Shift");
  await drag(-60, 35);
  await page.keyboard.up("Shift");
  const live = await camera();
  assert.notEqual(live, zoomed);
  assert.equal(hash(await download("Export PNG")), hash(png));
  assert.deepEqual(readPdf(await download("Export PDF")), pdf);
  await option.click();
  assert.equal(await option.getAttribute("aria-pressed"), "true");
  const current = await download("Export PNG");
  const { error, labelPixels } = await detail.evaluate(async (canvas, image) => {
    const img = new Image();
    img.src = "data:image/png;base64," + image;
    await img.decode();
    const out = document.createElement("canvas");
    out.width = img.width;
    out.height = img.height;
    // Match captureBrain's drawing context. WebKit uses a different
    // resampling path when willReadFrequently is enabled.
    const ctx = out.getContext("2d", { willReadFrequently: true });
    const pixels = source => {
      ctx.drawImage(source, 0, 0, out.width, out.height);
      return ctx.getImageData(0, 0, out.width, out.height).data;
    };
    const expected = pixels(canvas), actual = pixels(img);
    // Only the name and the four edge cues belong in the export. Keep
    // the zoom/reset toolbar and all other image pixels in the comparison.
    const labelPixels = [0, 0, 0, 0, 0];
    let delta = 0, samples = 0;
    for (let i = 0; i < expected.length; i += 4) {
      const u = (i / 4 % out.width) / out.width;
      const v = Math.floor(i / 4 / out.width) / out.height;
      const region = u > 0.03 && u < 0.2 && v > 0.045 && v < 0.1 ? 0
        : Math.abs(v - 0.49) < 0.03 && u < 0.065 ? 1
        : Math.abs(v - 0.49) < 0.03 && u > 0.935 ? 2
        : Math.abs(u - 0.5) < 0.04 && v < 0.06 ? 3
        : Math.abs(u - 0.5) < 0.04 && v > 0.94 ? 4 : -1;
      if (region >= 0) {
        if (actual[i+2] - actual[i] > 25) labelPixels[region]++;
      } else {
        for (let c = 0; c < 3; c++) delta += Math.abs(expected[i+c] - actual[i+c]);
        samples += 3;
      }
    }
    return { error: delta / samples, labelPixels };
  }, current.toString("base64"));
  assert.ok(labelPixels.every(count => count > 100), "Missing PNG orientation labels: " + labelPixels);
  assert.ok(error < 0.01, "Current PNG differed from the focused canvas by " + error);
  const extra = await deck();
  assert.equal(extra[0].title, "Current view");
  assert.deepEqual(extra[0].images, [hash(current)]);
  assert.deepEqual(extra.slice(1), slides);
  const extended = readPdf(await download("Export PDF"));
  assert.equal(extended.pages, pdf.pages + 1);
  assert.equal(extended.images[1], pdf.images[0]);
  assert.equal(new Set(extended.images).size, 2);
  assert.equal(await camera(), live);
  await page.keyboard.press("Escape");
  assert.notEqual(hash(await download("Export PNG")), hash(png));
  await click("Standard");
  await page.setViewportSize({width: 1030, height: 840});
  assert.equal(hash(await download("Export PNG")), hash(png));
});

test("a sketched four-view plan opens at the selected angles after repeated rotations", async t => {
  const { page, add, click, download, deck } = await app(t);
  await page.setViewportSize({ width: 1080, height: 768 });
  await add(["LFPS"]);
  await add(["LFPM"]);
  await click("Options for LFPM");
  const target = page.getByRole("checkbox", { name: "Show target and wire" });
  const svg = page.locator("[data-overview] svg");
  const drag = async ([u,v], ...points) => {
    const r = await svg.boundingBox();
    const move = (x,y) => page.mouse.move(r.x + x*r.width, r.y + y*r.height, { steps: 5 });
    await move(u,v);
    await page.mouse.down();
    for (const [x,y] of points) await move(x,y);
    await page.mouse.up();
  };
  await drag([.14,.19], [.20,.168]);
  await drag([.15,.69], [.123,.728]);
  const lfpm = svg.locator("[data-electrode]").filter({ hasText: "LFPM" });
  const entries = () => lfpm.locator("[data-entry]").evaluateAll(dots =>
    dots.map(e => [e.cx.baseVal.value, e.cy.baseVal.value, getComputedStyle(e).pointerEvents]));
  const before = await entries();
  assert.equal(before.length, 2);
  assert.equal(before.filter(dot => dot[2] === "none").length, 1);
  await target.uncheck();
  assert.deepEqual(await entries(), before);
  assert.equal(await lfpm.locator("[data-target]").count(), 0);
  await click("✏️ Draw Area");
  await drag([.235,.37], [.25,.342], [.286,.332], [.317,.34], [.339,.361], [.314,.391], [.258,.39], [.235,.37]);
  await page.locator(".annotation-title").waitFor();
  for (const selector of [".annotation-title", ".electrode-panel > .scroll", ".planner-toolbar"]) {
    assert.ok(await page.locator(selector).evaluate(el => el.scrollWidth <= el.clientWidth), selector + " overflowed");
  }
  await target.check();
  assert.equal(await lfpm.locator("[data-target]").count(), 2);
  await click("✏️ Draw Area");
  await click("Show wires");
  const png = async () => hash(await download("Export PNG"));
  const standard = await png();
  const seen = new Set([standard]);
  for (const end of [[.242,.145], [.10,.205]]) {
    await click("Current angle");
    await drag([.14,.17], end);
    const frame = await png();
    assert.ok(!seen.has(frame), "A new rotation reused an earlier image");
    seen.add(frame);
    const slides = await deck();
    assert.equal(slides[0].title, "Current view");
    assert.deepEqual(slides[0].images, [frame]);
    assert.equal(slides[1].title, "Both Hemispheres");
    await click("Standard");
    assert.equal(await png(), standard);
  }
});

test("PNG keeps the entry dot and toggles its label in standard and focused views without wires", async t => {
  const { page, add, click, download } = await app(t);
  await add(["LFMI"]);
  // Without wires, only the SVG overlay can supply the first marker's teal pixels.
  const entry = page.locator('.brain-layer:last-child svg circle:not([fill="transparent"])').first();
  const check = async named => {
    const png = await download("Export PNG");
    const [dot, label] = await entry.evaluate(async (circle, png) => {
      const img = new Image();
      img.src = "data:image/png;base64," + png;
      await img.decode();
      const box = circle.ownerSVGElement.viewBox.baseVal;
      const sx = img.width / box.width, sy = img.height / box.height;
      const ctx = document.createElement("canvas").getContext("2d");
      // Sample in SVG units centered on the live entry, with the label below it.
      ctx.drawImage(img, (circle.cx.baseVal.value - box.x - 32) * sx, (circle.cy.baseVal.value - box.y - 8) * sy,
        64 * sx, 44 * sy, 0, 0, 64, 44);
      const teal = (x,y,w,h) => {
        const p = ctx.getImageData(x,y,w,h).data;
        let n = 0;
        for (let i = 0; i < p.length; i += 4) if (Math.min(p[i+1],p[i+2]) > p[i] + 25) n++;
        return n;
      };
      return [teal(29,5,6,6), teal(0,20,64,20)];
    }, png.toString("base64"));
    assert.ok(dot >= 30, "PNG lost its entry dot");
    assert.equal(label > 15, named, "PNG label did not follow Show Names");
  };
  await check(true);
  await click("Show Names");
  await check(false);
  const r = await page.locator("[data-overview] canvas").boundingBox();
  await page.mouse.click(r.x + r.width/4, r.y + r.height/4);
  await click("Current angle");
  await check(false);
  await click("Show Names");
  await check(true);
});

test("editing one mirrored path updates its exported views and undo restores the original images", async t => {
  const { page, add, click, save, deck } = await app(t);
  await add(["LTAM"]);
  await click("Mirror R/L");
  await click("Show wires");
  const original = await save();
  assert.deepEqual(original.electrodes.map(e => e.name), ["LTAM", "RTAM"]);
  const axes = async () => (await deck()).slice(3, 6);
  const first = await axes();
  const entry = page.locator('[data-overview] svg circle:not([fill="transparent"])').first();
  const box = await entry.boundingBox();
  const x = box.x + box.width / 2, y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 14, y - 19, { steps: 6 });
  await page.mouse.up();
  const changed = await save();
  assert.ok(Number.isFinite(changed.electrodes[0].entry.depth));
  assert.deepEqual(changed.electrodes[0].target, original.electrodes[0].target);
  assert.deepEqual(changed.electrodes[1], original.electrodes[1]);
  const second = await axes();
  for (let i = 0; i < 3; i++) assert.notEqual(first[i].images[0], second[i].images[0]);
  assert.equal(first[1].images[1], second[1].images[1]);
  await click("↶ Undo");
  assert.deepEqual(await axes(), first);
  await click("↷ Redo");
  await click("Show Names");
  const hidden = await axes();
  assert.deepEqual(hidden.map(s => s.images), second.map(s => s.images));
  for (const s of hidden) assert.ok(!s.texts.includes("LTAM") && !s.texts.includes("RTAM"));
});

test("hidden, invalid, cross-side and grid paths are omitted, and renamed markers keep their hemisphere", async t => {
  const { page, add, click, deck, save, ready } = await app(t);
  await add(["LFMI", "RAI", "LTAM", "RTAM", "RTMM"]);
  await click("+ Add Electrode");
  await click("Grid/Strip");
  await click("4 x 4 grid");
  await click("Add Grid");
  await click("Show wires");
  const plan = await save();
  const find = name => plan.electrodes.find(e => e.name === name);
  find("LFMI").name = "RX";
  find("RAI").showTarget = false;
  find("LTAM").target = { ...find("RTAM").target };
  find("RTAM").entry.depth = 9999;
  find("RTMM").entry = { x: 0.99, y: 0.01, depth: null };
  await page.goto(url);
  await page.locator('input[accept*=".ieegmap"]').setInputFiles({
    name: "mixed.ieegmap", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(plan)),
  });
  await ready();
  await click("Show wires");
  const slides = await deck();
  const names = plan.electrodes.map(e => e.name);
  assert.deepEqual(slides.slice(3, 6).map(s => s.title), views);
  for (const s of slides.slice(3, 6)) assert.deepEqual(s.texts.filter(n => names.includes(n)), ["RX"]);
  assert.equal(slides[1].texts.filter(n => n === "RX").length, 2);
  assert.ok(!slides[2].texts.includes("RX"));
  for (const s of slides.slice(1, 3)) assert.equal(s.texts.filter(n => n === "LTAM").length, 1);
  const warnings = slides.at(-1).texts.join(" ");
  for (const n of ["LTAM", "RTAM", "RTMM"]) assert.ok(warnings.includes(n));
  await click("Options for RX");
  await page.getByRole("checkbox", { name: "Show target and wire" }).uncheck();
  assert.equal((await deck()).length, 4);
  await click("↶ Undo");
  assert.equal((await deck()).length, 7);
});

test("hiding the LFPI target preserves its entry, deleting LFPI clears every projection", async t => {
  const { page, add, click, save, ready, download, deck } = await app(t);
  await page.setViewportSize({ width: 1080, height: 766 });
  await add(["LFPS"]);
  await page.keyboard.press("Escape");
  const initial = (await save()).electrodes;
  const png = () => download("Export PNG").then(hash);
  const firstOnly = await png();
  await add(["LFPI"]);
  const overview = page.locator("[data-overview]");
  const names = overview.locator("[data-electrode-name]");
  const lfpi = names.filter({ hasText: "LFPI" });
  assert.equal(await lfpi.count(), 2);
  const readable = () => names.evaluateAll(labels => labels.every(label => {
    const style = getComputedStyle(label);
    const size = parseFloat(style.fontSize) * label.getScreenCTM().a;
    return size >= 11.9 && Number(getComputedStyle(label.parentElement).opacity) === 1;
  }));
  assert.ok(await readable(), "Selecting LFPI made the other electrode unreadable");
  await click("Options for LFPI");
  await page.getByRole("checkbox", { name: "Show target and wire" }).uncheck();
  await click("Options for LFPI");
  await page.getByText("Entry only", { exact: true }).waitFor();
  assert.equal(await lfpi.count(), 2);
  assert.equal(await overview.locator("[data-electrode]").filter({ hasText: "LFPI" }).locator("[data-target]").count(), 0);
  assert.equal((await save()).electrodes[1].showTarget, false);
  await click("Show target");
  assert.equal(await lfpi.count(), 2);
  page.once("dialog", dialog => dialog.dismiss());
  await click("Delete LFPI");
  assert.equal(await lfpi.count(), 2, "Cancel deleted an electrode");
  page.once("dialog", dialog => dialog.accept());
  await click("Delete LFPI");
  assert.equal(await lfpi.count(), 0);
  assert.deepEqual((await save()).electrodes, initial);
  assert.equal(await png(), firstOnly);
  await click("↶ Undo");
  assert.equal(await lfpi.count(), 2);
  await click("↷ Redo");
  assert.equal(await lfpi.count(), 0);
  await page.reload();
  await ready();
  assert.deepEqual((await save()).electrodes, initial);
  const slides = await deck();
  assert.ok(slides.every(s => !s.texts.includes("LFPI")));
});

test("deleting a wire clears both canvases and the current slide after zoom and rotation", async t => {
  const { page, add, click, download, deck } = await app(t);
  await add(["LFPS"]);
  await page.keyboard.press("Escape");
  await click("Show wires");
  const overview = page.locator("[data-overview] canvas");
  const r = await overview.boundingBox();
  const x = r.x + r.width/3, y = r.y + r.height/3;
  await page.mouse.click(x, y);
  const focused = page.locator(".brain-layer:not([data-overview]) canvas");
  await focused.waitFor();
  await page.mouse.move(x,y);
  await page.mouse.down();
  await page.mouse.move(x + 125,y + 36,{steps: 6});
  await page.mouse.up();
  await page.mouse.wheel(0, -110);
  await page.waitForFunction(() => parseInt(document.querySelector(".brain-controls span").textContent) > 100);
  await click("Current angle");
  const snapshot = () => Promise.all([overview, focused].map(c => c.evaluate(el => el.toDataURL()).then(hash)));
  const baseline = await snapshot();
  const png = hash(await download("Export PNG"));
  await add(["LFPI"]);
  const both = await snapshot();
  both.forEach((img,i) => assert.notEqual(img, baseline[i]));
  page.once("dialog", dialog => dialog.accept());
  await click("Delete LFPI");
  assert.deepEqual(await snapshot(), baseline);
  assert.equal(hash(await download("Export PNG")), png);
  const slides = await deck();
  assert.deepEqual(slides.find(s => s.title === "Current view").images, [png]);
  assert.ok(slides.every(s => !s.texts.includes("LFPI")));
});

test("names stay separated from one another and the markers across four crowded views", async t => {
  const { page, add, click } = await app(t);
  await add();
  const svg = page.locator("[data-overview] svg");
  const check = async () => {
    const counts = await svg.evaluate(root => {
      const boxes = selector => [...root.querySelectorAll(selector)].map(el => el.getBoundingClientRect());
      const names = boxes("[data-electrode-name]");
      const marks = boxes("[data-entry], [data-target] path");
      const overlap = (a,b) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
      return {
        names: names.length, markers: marks.length,
        overlapping: names.filter((a, i) => names.slice(i+1).some(b => overlap(a,b))).length,
        covered: names.filter(a => marks.some(b => overlap(a,b))).length,
      };
    });
    assert.deepEqual(counts, { names: 160, markers: 320, overlapping: 0, covered: 0 });
  };
  await check();
  const r = await svg.boundingBox();
  for (const tile of [0,1,2,3]) {
    const x = r.x + r.width*(tile%2 ? 0.61 : 0.11), y = r.y + r.height*(tile>1 ? 0.55 : 0.05);
    await page.mouse.move(x,y);
    await page.mouse.down();
    await page.mouse.move(x + r.width*0.24, y + r.width*0.025, { steps: 4 });
    await page.mouse.up();
    await check();
  }
  await click("Show wires");
  await check();
  await click("Show Names");
  assert.equal(await svg.locator("[data-electrode-name]").count(), 0);
});

test("LFMI entry and LTMM target separate in focus without moving either trajectory", async t => {
  const { page, add, click, save, download, deck } = await app(t);
  await add(["LFMI", "LTMM"]);
  const initial = await save();
  const box = await page.locator("[data-overview] canvas").boundingBox();
  await page.mouse.click(box.x + box.width * .11, box.y + box.height * .12);
  const svg = page.locator(".brain-layer:not([data-overview]) svg");
  await svg.waitFor();
  const frame = await svg.boundingBox();
  // This oblique view aligns the two distinct reference-model endpoints.
  const x = frame.x + frame.width * .2, y = frame.y + frame.height * .13;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + frame.width * .280744, y + frame.width * .304732, { steps: 12 });
  await page.mouse.up();
  const check = () => svg.evaluate(root => {
    const entry = root.querySelectorAll("[data-electrode]")[0].querySelector("[data-entry]");
    const target = [...root.querySelectorAll("[data-electrode]")[1].querySelectorAll("[data-target]")][1];
    const line = target.parentElement.querySelector("[data-marker-connector] line");
    const arm = target.querySelector("line");
    const center = [(+arm.getAttribute("x1") + +arm.getAttribute("x2"))/2,
      (+arm.getAttribute("y1") + +arm.getAttribute("y2"))/2];
    const rect = entry.getBoundingClientRect(), cross = target.querySelector("path").getBoundingClientRect();
    return {
      entry: [+entry.getAttribute("cx"), +entry.getAttribute("cy")], center,
      connector: line && ["x1", "y1", "x2", "y2"].map(k => +line.getAttribute(k)),
      overlap: rect.left < cross.right && cross.left < rect.right && rect.top < cross.bottom && cross.top < rect.bottom,
    };
  });
  const result = await check();
  assert.equal(result.overlap, false);
  assert.ok(result.connector, "The overlapping target should have a connector");
  assert.ok(Math.hypot(result.connector[0] - result.entry[0], result.connector[1] - result.entry[1]) < 5);
  assert.ok(Math.hypot(result.connector[2] - result.center[0], result.connector[3] - result.center[1]) < .001);
  const anchor = await svg.evaluate((root, p) => {
    const { x, y } = new DOMPoint(...p).matrixTransform(root.getScreenCTM());
    return { x, y };
  }, result.entry);
  await page.mouse.move(anchor.x, anchor.y);
  await page.mouse.wheel(0, -180);
  await page.waitForFunction(() => parseInt(document.querySelector(".brain-controls span").textContent) > 100);
  assert.equal((await check()).overlap, false);
  await click("Show wires");
  assert.equal((await check()).overlap, false);
  await click("Current angle");
  const png = await download("Export PNG");
  assert.deepEqual((await deck()).find(s => s.title === "Current view").images, [hash(png)]);
  assert.deepEqual((await save()).electrodes, initial.electrodes);
});

test("dragging a displaced editable marker applies the pointer movement at its true endpoint", async t => {
  const { page, add, click, save, importPlan } = await app(t);
  await add(["LFMI", "LTMM"]);
  const fixture = await save();
  const [first, second] = fixture.electrodes;
  second.entry = { ...first.entry };
  await importPlan(fixture);
  const initial = await save();
  const box = await page.locator("[data-overview] canvas").boundingBox();
  await page.mouse.click(box.x + box.width * .11, box.y + box.height * .12);
  const svg = page.locator(".brain-layer:not([data-overview]) svg");
  const group = svg.locator("[data-electrode]").nth(1);
  const entry = group.locator('[data-entry="handle"]');
  const anchor = await group.locator("[data-marker-connector] line").first().evaluate(line => {
    const p = new DOMPoint(line.x1.baseVal.value, line.y1.baseVal.value).matrixTransform(line.getScreenCTM());
    return { x: p.x, y: p.y };
  });
  const r = await entry.boundingBox();
  const start = { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(start.x, start.y + 40, { steps: 8 });
  await page.mouse.up();
  const after = await save();
  assert.deepEqual(after.electrodes[0], initial.electrodes[0]);
  assert.notDeepEqual(after.electrodes[1].entry, initial.electrodes[1].entry);
  assert.deepEqual(after.electrodes[1].target, initial.electrodes[1].target);
  const end = await entry.boundingBox();
  assert.ok(Math.hypot(end.x + end.width / 2 - anchor.x, end.y + end.height / 2 - anchor.y - 40) < 2);
  await click("↶ Undo");
  assert.deepEqual((await save()).electrodes, initial.electrodes);
});

test("full library paginates each camera and table without losing or duplicating an electrode", async t => {
  const { page, add, click, ready, deck, save } = await app(t);
  await add();
  const plan = await save();
  const names = plan.electrodes.map(e => e.name).sort();
  assert.equal(new Set(names).size, 80);
  await click("Show wires");
  const slides = await deck();
  assert.ok(slides.reduce((sum, s) => sum + s.leaders, 0) > 200);
  for (const select of [s => s.table, ...views.map(title => s => s.title === title)]) {
    const matching = slides.filter(select);
    assert.ok(matching.length > 1);
    assert.deepEqual(matching.flatMap(s => s.texts.filter(n => names.includes(n))).sort(), names);
  }
  await page.reload();
  await ready();
  assert.deepEqual((await save()).electrodes, plan.electrodes);
});

test("a reload immediately after an edit restores the last completed change", async t => {
  const { page, add, ready, save } = await app(t);
  await add(["LFMI", "RTAM", "LAI"]);
  await page.reload();
  await ready();
  assert.deepEqual((await save()).electrodes.map(e => e.name).sort(), ["LAI", "LFMI", "RTAM"]);
  await page.getByPlaceholder(/Patient \/ case label/).fill("SYNTHETIC");
  await page.reload();
  await ready();
  assert.equal((await save()).patientLabel, "SYNTHETIC");
});

test("keyboard shortcuts in Add Electrode leave the selected wire untouched", async t => {
  const { page, add, click, save } = await app(t);
  await add(["LFMI"]);
  const before = await save();
  await click("+ Add Electrode");
  await click("Grid/Strip");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Delete");
  await page.keyboard.press("Escape");
  assert.equal(await page.getByRole("button", { name: "Close", exact: true }).count(), 0);
  assert.deepEqual((await save()).electrodes, before.electrodes);
});

test("a right-side grid starts on the right in the planner and PowerPoint", async t => {
  const { page, click, save, deck, importPlan } = await app(t);
  await click("+ Add Electrode");
  await click("Grid/Strip");
  await click("4 x 4 grid");
  await page.getByRole("combobox").selectOption("R");
  await click("Add Grid");
  const plan = await save();
  const [grid] = plan.electrodes;
  assert.ok(grid.center.x > 0.5, grid.name + " at x=" + grid.center.x);
  const slides = await deck();
  assert.ok(slides[2].texts.includes(grid.name));
  assert.ok(!slides[1].texts.includes(grid.name));
  const numbers = s => s.texts.filter(v => /^\d+$/.test(v)).map(Number);
  assert.deepEqual(numbers(slides[2]), Array.from({ length: 16 }, (_, i) => i+1));
  assert.deepEqual(numbers(slides[1]), []);
  await click("Options for " + grid.name);
  await page.getByRole("checkbox", { name: "Show contact numbers" }).uncheck();
  assert.deepEqual(numbers((await deck())[2]), []);
  grid.center.x = 0.5;
  grid.rotation = 31;
  await importPlan(plan);
  const [, left, right] = await deck();
  assert.equal(numbers(left).length, 8);
  assert.equal(numbers(right).length, 8);
  assert.deepEqual([...numbers(left), ...numbers(right)].sort((a,b) => a-b), numbers(slides[2]));
});

test("a failed 3D load cannot silently export a flat image or lose the plan", async t => {
  const { page, add, ready, click, save, deck } = await app(t);
  await add(["LTAM", "RFMI"]);
  const before = await save();
  const mesh = "**/cortex/fsaverage6.bin";
  await page.route(mesh, route => route.fulfill({ status: 503, body: "" }));
  await page.reload();
  await page.getByText(/3D unavailable/).first().waitFor();
  for (const name of ["Export PPTX", "Export PDF", "Export PNG", "Show wires"]) {
    assert.ok(await page.getByRole("button", { name, exact: true }).isDisabled(), name);
  }
  assert.deepEqual((await save()).electrodes, before.electrodes);
  await page.unroute(mesh);
  await click("Retry 3D");
  await ready();
  await click("Show wires");
  assert.deepEqual((await deck()).slice(3,6).map(s => s.title), views);
});

test("a broken plan import leaves the previous valid plan recoverable", async t => {
  const { page, add, click, ready, save } = await app(t);
  await add(["LTAM"]);
  const valid = await save();
  await page.goto(url);
  const restore = page.getByRole("button", { name: "Restore Last Session" }).and(page.locator(":enabled"));
  await restore.waitFor();
  const broken = structuredClone(valid);
  delete broken.electrodes[0].target;
  await page.locator('input[accept*=".ieegmap"]').setInputFiles({
    name: "broken.ieegmap", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(broken)),
  });
  await page.getByRole("alert").waitFor();
  await restore.click();
  await ready();
  assert.deepEqual((await save()).electrodes, valid.electrodes);
});

test("restoring a notes-only case, then discarding, resets drafts, search and cameras", async t => {
  const { page, click, ready, save } = await app(t);
  await click("Plan Notes");
  await page.getByPlaceholder(/Plan-level notes/).fill("Synthetic note");
  await page.goto(url);
  await page.getByRole("button", { name: "Restore Last Session" }).and(page.locator(":enabled")).click();
  await ready();
  assert.equal((await save()).planNotes, "Synthetic note");
  const search = page.getByPlaceholder(/Search name/);
  await search.fill("Synthetic query");
  await click("Show wires");
  const canvas = page.locator("[data-overview] canvas");
  const { x, y, width, height } = await canvas.boundingBox();
  await page.mouse.click(x + width/4, y + height/4);
  await click("Zoom in");
  await click("T Add Text");
  await page.getByPlaceholder("Label text").fill("Old label");
  page.once("dialog", dialog => dialog.accept());
  await click("Discard Saved Plan");
  await page.getByPlaceholder("Label text").waitFor({ state: "hidden" });
  await ready();
  assert.equal(await search.inputValue(), "");
  assert.equal(await page.getByRole("slider", { name: "Brain opacity" }).inputValue(), "100");
  assert.equal(await page.getByRole("button", { name: "Show wires" }).getAttribute("aria-pressed"), "false");
  assert.equal(await page.locator(".brain-controls").count(), 0);
  await page.mouse.click(x + width/4, y + height/4);
  const fresh = await save();
  assert.deepEqual(fresh.texts, []);
  assert.equal(fresh.planNotes, "");
});

test("older fields and annotation order survive import, export and reload", async t => {
  const { page, add, ready, save, importPlan, deck } = await app(t);
  await add(["LFMI", "RTAM"]);
  const plan = await save();
  delete plan.electrodes[0].order;
  delete plan.electrodes[1].notes;
  const point = { x: 0.2, y: 0.3 };
  const color = "#123456";
  plan.texts = ["z","a"].map(id => ({ id, content: id, position: point, fontSize: 24, bold: true, color }));
  plan.sketches = ["y","b"].map(id => ({ id, label: id, color, opacity: 0.3,
    points: [point, {x: 0.23, y: 0.25}, {x: 0.26, y: 0.28}] }));
  await importPlan(plan);
  await page.reload();
  await ready();
  const actual = await save();
  assert.deepEqual(actual.electrodes.map(e => e.name), plan.electrodes.map(e => e.name));
  assert.deepEqual(actual.texts, plan.texts);
  assert.deepEqual(actual.sketches, plan.sketches);
  assert.equal((await deck()).length, 4);
});

test("custom mirrors keep explicit depth, off-surface picks and target visibility", async t => {
  const { page, click, add, save, deck } = await app(t);
  await add(["LAI"]);
  const entry = page.locator('[data-overview] svg circle:not([fill="transparent"])').first();
  const drag = async (dx,dy) => {
    const box = await entry.boundingBox();
    const x = box.x + box.width/2, y = box.y + box.height/2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + dx, y + dy, { steps: 4 });
    await page.mouse.up();
  };
  await drag(10, 10);
  await click("Options for LAI");
  await page.getByRole("checkbox", { name: "Show target and wire" }).uncheck();
  await click("Mirror R/L");
  const [original, mirrored] = (await save()).electrodes;
  assert.ok(Number.isFinite(original.lateralStart.depth));
  assert.equal(mirrored.lateralStart.depth, original.lateralStart.depth);
  assert.equal(mirrored.showTarget, false);
  await click("Show wires");
  assert.equal((await deck()).length, 4);
  await click("↶ Undo");
  await click("↶ Undo");
  await drag(-350,-250);
  await click("Mirror R/L");
  assert.deepEqual((await save()).electrodes.map(e => e.lateralStart.depth), [null, null]);
  assert.equal((await deck()).length, 4);
});

test("long plan notes and detailed table rows fit across multiple slides", async t => {
  const { add, save, importPlan, deck } = await app(t);
  await add();
  const plan = await save();
  plan.electrodes = plan.electrodes.slice(0,16);
  const lines = Array.from({length: 65}, (_, i) => "Synthetic note " + i);
  plan.planNotes = lines.join("\n");
  for (const e of plan.electrodes) {
    e.entryName = "Long description for an independently named entry ".repeat(2).trim();
    e.notes = "Observation for " + e.name;
  }
  await importPlan(plan);
  const slides = await deck();
  assert.equal(slides[0].table, false);
  const rows = slides.filter(s => s.table).flatMap(s => s.texts);
  for (const e of plan.electrodes) assert.equal(rows.filter(v => v === e.name).length, 1);
  const notes = slides.filter(s => s.title.startsWith("Notes"));
  assert.ok(notes.length >= 4);
  const content = notes.flatMap(s => s.texts);
  assert.deepEqual(content.filter(s => s.startsWith("Synthetic note")), lines);
  for (const e of plan.electrodes) assert.ok(content.some(v => v.includes(e.notes)));
});

test("Escape and Undo mid-drag release the marker and keep autosave working", async t => {
  const { page, add, click, save, ready } = await app(t);
  await add(["LTAM"]);
  const initial = await save();
  const start = async selector => {
    const dot = page.locator(selector + ' svg circle:not([fill="transparent"])').first();
    const r = await dot.boundingBox();
    const x = r.x + r.width/2, y = r.y + r.height/2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x+10, y+5, { steps: 4 });
  };
  const interrupt = async key => {
    await page.keyboard.press(key);
    await page.mouse.move(1,1);
    await page.mouse.up();
    await page.getByPlaceholder(/Patient \/ case label/).fill(key);
    await page.reload();
    await ready();
    const saved = await save();
    assert.equal(saved.patientLabel, key);
    return saved.electrodes;
  };
  await start("[data-overview]");
  assert.deepEqual(await interrupt("Control+z"), initial.electrodes);
  const r = await page.locator("[data-overview] canvas").boundingBox();
  await page.mouse.click(r.x + r.width * 0.23, r.y + r.height * 0.13);
  await click("Zoom in");
  await start(".brain-layer:not([data-overview])");
  const [moved] = await interrupt("Escape");
  assert.ok(Number.isFinite(moved.entry.depth));
  assert.notDeepEqual(moved.entry, initial.electrodes[0].entry);
  assert.deepEqual(moved.target, initial.electrodes[0].target);
});

test("both manual orientations respect the selected side, including after switching figures", async t => {
  const { page, click, ready, save, deck } = await app(t);
  for (const si of [false, true]) {
    await click("+ Add Electrode");
    await click("Create");
    if (si) await click("Superior–Inferior");
    await page.getByRole("combobox").first().selectOption("R");
    await click("Add & Place Manually");
  }
  const { electrodes } = await save();
  assert.ok(electrodes[0].entry.x > 0.5 && electrodes[0].target.x > 0.5);
  assert.ok(electrodes[1].lateralStart.x > 0.5 && electrodes[1].lateralEnd.x > 0.5);
  await click("Show wires");
  const axes = (await deck()).slice(3,6);
  assert.deepEqual(axes.map(s => s.title), views);
  for (const name of ["Legacy", "New", "3D"]) {
    page.once("dialog", d => d.accept());
    await click(name);
    if (name === "3D") await ready();
    else assert.equal(await page.locator("[data-overview] canvas").count(), 0);
    assert.equal(await page.getByRole("button", { name: "Current angle" }).count(), name === "3D" ? 1 : 0);
    assert.equal(await page.getByRole("slider", { name: "Brain opacity" }).count(), name === "3D" ? 1 : 0);
    assert.deepEqual((await save()).electrodes, electrodes);
  }
  assert.deepEqual((await deck()).slice(3,6), axes);
});

test("a rejected local write warns the user and still allows a plan download", async t => {
  const { page, add, save, ready } = await app(t);
  await add(["LTAM", "RFMI"]);
  // Reject only the intended edit. The preceding Add Electrode write
  // may still be in flight when the failure is injected.
  await page.evaluate(() => {
    window.testWriteAborted = false;
    const rejected = new WeakSet();
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function(value, ...args) {
      if (this.name === "session" && value.patientLabel === "Synthetic unsaved") {
        rejected.add(this.transaction);
        this.transaction.addEventListener("abort", () => { window.testWriteAborted = true; }, { once: true });
      }
      return put.call(this, value, ...args);
    };
    const commit = IDBTransaction.prototype.commit;
    IDBTransaction.prototype.commit = function() {
      if (rejected.has(this)) this.abort();
      else commit.call(this);
    };
  });
  const label = page.getByPlaceholder(/Patient \/ case label/);
  await label.fill("Synthetic unsaved");
  // Check the alert after IndexedDB delivers the abort and any earlier
  // commit, so a warning that disappears immediately cannot pass.
  await page.waitForFunction(() => window.testWriteAborted);
  const warning = page.getByRole("alert").filter({hasText: "Autosave failed"});
  await warning.waitFor();
  assert.equal((await save()).patientLabel, "Synthetic unsaved");
  await label.fill("Synthetic recovered");
  await warning.waitFor({ state: "hidden" });
  await page.reload();
  await ready();
  const recovered = await save();
  assert.equal(recovered.patientLabel, "Synthetic recovered");
  assert.equal(recovered.electrodes.length, 2);
});
