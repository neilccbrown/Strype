// Issue #1139: Safari 27.2 (WebKit bug 329421) made numbers passed from Javascript to Python turn into
// zero or garbage once the code doing the conversion had run a few thousand times.  In Strype this showed
// as actors jumping to the centre or the edges of the world.  We patch Pyodide to avoid it (see PATCHES in
// scripts/download-pyodide-libs.cjs).  Note that Playwright's WebKit may not have the Safari bug, so
// passing there does not show that real Safari is fine; run the program below in Safari to check that.
import {expect, test} from "@playwright/test";
import fs from "fs";
import {createRequire} from "node:module";
import {loadContent} from "../support/loading-saving";
import {checkConsoleContent, runToFinish} from "../support/execution";
import {setupStrypeTest} from "../support/general";

const {getPyodideDirName, PATCHES} = createRequire(__filename)("../../../scripts/download-pyodide-libs.cjs");

test.beforeEach(async ({page, browserName}, testInfo) => {
    await setupStrypeTest(page, browserName, testInfo, {timeoutMs: 120000});
});

test.describe("Numbers passed from Javascript to Python", () => {
    test("The downloaded Pyodide has our patches applied", () => {
        for (const {file, find, replace} of PATCHES) {
            const content = fs.readFileSync(`public/pyodide/${getPyodideDirName()}/${file}`, "utf-8");
            expect(content.includes(replace)).toBe(true);
            expect(content.includes(find)).toBe(false);
        }
    });

    test("An actor's location stays correct after being read many times", async ({page}) => {
        await loadContent(page, `
from strype.graphics import *
from pyodide.code import run_js
actor = Actor(Image(10, 10))
big = run_js("({n: -123456789012})")
bad = 0
for i in range(20000):
    x = (i % 700) - 350 + 0.25
    y = (i % 500) - 250 + 0.5
    actor.set_location(x, y)
    if actor.get_exact_x() != x or actor.get_exact_y() != y or big.n != -123456789012:
        bad = bad + 1
print("Wrong:", bad)
`);
        await runToFinish(page);
        await checkConsoleContent(page, "Wrong: 0\n");
    });
});
