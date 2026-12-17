import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import Papa from "papaparse";

const read = name => readFileSync(new URL(`../public/${name}`, import.meta.url), "utf8");

// Check the planner's own left/right convention, independently of the renderer.
for (const suffix of ["", "-v2"]) {
  const { referenceWidth, referenceHeight } = JSON.parse(read(`brain-regions${suffix}.json`));
  const csv = Papa.parse(read(`anatomy-library${suffix}.csv`), { header: true, skipEmptyLines: true });
  const si = JSON.parse(read(`superior-inferior-regions${suffix}.json`));
  const rows = csv.data.map(r => ({
    name: r.ElectrodeName,
    entry: r.PreferredEntry,
    target: r.TargetName,
    points: [[+r.EntryX, +r.EntryY], [+r.TargetX, +r.TargetY]],
  }));
  for (const [name, r] of Object.entries(si)) {
    rows.push({ name, entry: r.preferredEntry, target: r.targetName, points: [r.lateralStart, r.lateralEnd] });
  }

  const library = suffix ? "3D and New" : "Legacy";
  test(`${library} markers agree with the named hemisphere`, () => {
    assert.deepEqual(csv.errors, []);
    assert.equal(new Set(rows.map(r => r.name)).size, rows.length);
    for (const { name, points } of rows) {
      assert.match(name, /^[LR]/);
      for (const [x, y] of points) {
        assert.ok(x > 0 && x < referenceWidth && y > 0 && y < referenceHeight, name);
        assert.equal(x < referenceWidth / 2 ? "L" : "R", name[0], name);
      }
    }
  });

  test(`${library} entry and target labels agree with the named hemisphere`, () => {
    const conflicts = rows.filter(({ name, entry, target }) => {
      const opposite = name[0] === "L" ? /\b(right|R)\b/i : /\b(left|L)\b/i;
      return opposite.test(entry) || opposite.test(target);
    });
    assert.deepEqual(conflicts.map(r => r.name), []);
    for (const code of ["TMM", "TPM", "TPI", "AI", "PI"]) {
      const left = rows.find(r => r.name === "L" + code);
      const right = rows.find(r => r.name === "R" + code);
      assert.match(left.target, /\bleft\b/i);
      assert.match(right.target, /\bright\b/i);
      assert.equal(right.target.replace(/\bright\b/i, ""), left.target.replace(/\bleft\b/i, ""));
      assert.equal(right.entry, left.entry.replace(/^L /, "R "));
    }
  });
}
