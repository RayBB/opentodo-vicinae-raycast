// Unit checks for the date and text helpers: npm run test:unit
import assert from "node:assert/strict";
import { formatTypedDate, parseTypedDate, plainFirstLine } from "../src/dates";

const today = new Date(2026, 11, 14); // Monday 14 December 2026
const cases: [string, string | null | undefined][] = [
  ["", null],
  ["  ", null],
  ["2026-12-20", "2026-12-20"],
  ["2027-2-3", "2027-02-03"],
  ["2026-02-31", undefined],
  ["today", "2026-12-14"],
  ["Tomorrow", "2026-12-15"],
  ["friday", "2026-12-18"],
  ["fri", "2026-12-18"],
  ["next fri", "2026-12-18"],
  ["monday", "2026-12-21"],
  ["in 3 days", "2026-12-17"],
  ["in 2 weeks", "2026-12-28"],
  ["20 Dec", "2026-12-20"],
  ["Dec 20", "2026-12-20"],
  ["December 20th", "2026-12-20"],
  ["3 jan", "2027-01-03"],
  ["14 dec", "2026-12-14"],
  ["Sun 20 Dec 2026", "2026-12-20"],
  ["Mon, 4 Jan 2027", "2027-01-04"],
  ["30 feb", undefined],
  ["soon", undefined],
  ["20", undefined],
];
let failed = 0;
for (const [input, want] of cases) {
  const got = parseTypedDate(input, today);
  if (got !== want) {
    failed++;
    console.log(`FAIL parseTypedDate(${JSON.stringify(input)}) = ${got}, want ${want}`);
  }
}
for (const d of ["2026-12-20", "2027-01-04", "2028-02-29"]) {
  const shown = formatTypedDate(d);
  if (parseTypedDate(shown, today) !== d) {
    failed++;
    console.log(`FAIL round trip ${d} -> ${shown}`);
  }
}
assert.equal(formatTypedDate(null), "");

const lines: [string | null, string | undefined][] = [
  [null, undefined],
  ["", undefined],
  ["## Faster author search\n\nmore", "Faster author search"],
  ["\n\n> quoted **bold** text", "quoted bold text"],
  ["- [ ] check the [docs](https://example.com)", "check the docs"],
  ["1. first `code` step", "first code step"],
  ["```\nconst x = 1\n```", "const x = 1"],
  ["Plain note with snake_case_name", "Plain note with snake_case_name"],
  ["*Emphasis* and _more_", "Emphasis and more"],
];
for (const [input, want] of lines) {
  const got = plainFirstLine(input);
  if (got !== want) {
    failed++;
    console.log(`FAIL plainFirstLine(${JSON.stringify(input)}) = ${JSON.stringify(got)}, want ${JSON.stringify(want)}`);
  }
}
console.log(failed ? `${failed} failed` : `all ${cases.length + 3 + lines.length} passed`);
process.exit(failed ? 1 : 0);
