import assert from "node:assert/strict";
import {spawnSync} from "node:child_process";
import {readFileSync, mkdtempSync, rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import test from "node:test";
import {validate, toCsv} from "../docs/validator.mjs";

const sample = readFileSync(new URL("../docs/sample.csv", import.meta.url), "utf8");
const header = sample.split("\n")[0];

test("browser and Python agree on the complete sample report and accepted rows", () => {
  const temp = mkdtempSync(join(tmpdir(), "robot-validator-"));
  try {
    const out = join(temp, "results");
    const run = spawnSync(process.env.PYTHON || "python", ["robot_dataset.py", "docs/sample.csv", "--out", out],
      {cwd: new URL("../", import.meta.url), encoding: "utf8"});
    assert.equal(run.status, 0, run.stderr);
    const result = validate(sample);
    assert.deepEqual(JSON.parse(JSON.stringify(result.report)),
      JSON.parse(readFileSync(join(out, "report.json"), "utf8")));
    assert.deepEqual(result.cleaned, validate(readFileSync(join(out, "cleaned.csv"), "utf8")).cleaned);
  } finally {
    rmSync(temp, {recursive: true, force: true});
  }
});

test("accepts quoted fields and BOM, and rejects malformed records", () => {
  assert.equal(validate(`\uFEFF${header}\r\n"e",0,0,0,0,0,0\r\n`).cleaned.length, 1);
  assert.throws(() => validate(`${header}\ne,0\n`), /wrong number/);
  assert.throws(() => validate(`${header}\n"e`), /Unclosed/);
});

test("handles special episode names and guards spreadsheet exports", () => {
  const result = validate(`${header}\n__proto__,0,0,0,0,0,0\n=1+1,1,0,0,0,0,0\n`);
  assert.equal(result.report.episodes.__proto__.missing_frame_ranges.length, 0);
  assert.match(toCsv(result.fields, result.rejected, true), /"'=1\+1"/);
});
