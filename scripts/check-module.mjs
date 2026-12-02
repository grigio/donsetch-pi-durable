#!/usr/bin/env node
/**
 * Load the module without Pi Pocket and check the static tool surface.
 */
import { readFile, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const create = (await import("../donsetch.ts")).default;
const lock = JSON.parse(await readFile(new URL("../tools.lock.json", import.meta.url), "utf8"));
const agentDir = await mkdtemp(join(tmpdir(), "donsetch-agent-"));
const notices = [];
let dispose;

try {
    const extension = await create(
        {
            agentDir,
            notice: (level, message) => notices.push({ level, message }),
            text: { defang: (text) => text, quoted: (text) => text },
        },
        {
            onDispose: (run) => {
                dispose = run;
            },
        },
    );

    const names = extension.tools.map((tool) => tool.name);
    const expected = ["web_fetch", "web_search", "web_crawl", "web_screenshot"];
    const missing = expected.filter((name) => !names.includes(name));

    if (missing.length > 0) {
        throw new Error(`missing tools: ${missing.join(",")}`);
    }

    const extra = names.filter((name) => !expected.includes(name));

    if (extra.length > 0) {
        console.log(`new tools need review: ${extra.join(", ")}`);
    }

    const readOnly = Object.fromEntries(extension.tools.map((tool) => [tool.name, tool.annotations?.readOnlyHint]));
    // web_crawl writes crawl data under the user's cache, so it is not read-only. The other three only read:
    // donsetch 5 removed page actions from web_fetch.
    const MUST_READ_ONLY = ["web_fetch", "web_search", "web_screenshot"];
    const MUST_WRITE = ["web_crawl"];

    for (const name of expected) {
        if (MUST_READ_ONLY.includes(name) && readOnly[name] !== true) {
            throw new Error(`${name} must be read-only`);
        }

        if (MUST_WRITE.includes(name) && readOnly[name] !== false) {
            throw new Error(`${name} must not be read-only, because it keeps data on disk`);
        }

        const tool = extension.tools.find((candidate) => candidate.name === name);

        if (MUST_READ_ONLY.includes(name) && tool?.replay !== "safe") {
            throw new Error(`${name} must be safe to replay`);
        }

        if (MUST_WRITE.includes(name) && tool?.replay !== "unsafe") {
            throw new Error(`${name} must not be replayed, because it keeps data on disk`);
        }

        if (/Page actions/.test(tool.description)) {
            throw new Error(`${name} must not warn about page actions`);
        }
    }

    for (const name of MUST_WRITE) {
        const tool = extension.tools.find((candidate) => candidate.name === name);

        if (!/keeps crawl data/i.test(tool.description)) {
            throw new Error(`${name} must say that it keeps crawl data on disk`);
        }
    }

    console.log(`module loads with donsetch ${lock.donsetch}: ${names.join(", ")}`);
} finally {
    if (dispose !== undefined) {
        await dispose();
    }

    await rm(agentDir, { recursive: true, force: true });
}
