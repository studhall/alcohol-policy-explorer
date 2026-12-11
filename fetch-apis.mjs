import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { access, mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL(".", import.meta.url));
const output = resolve(process.argv[2] ?? "raw");
const verifyOnly = process.argv.includes("--verify-only");
const maxTopics = 6;
const endpoint = "https://alcoholpolicy.niaaa.nih.gov/policy-topics/download-policy-topic-data";
const rscript = process.env.RSCRIPT || "Rscript";
const source = await readFile(join(root, "catalog-seed.tsv"), "utf8");
const topics = source.trimEnd().split(/\r?\n/).slice(1).map(line => {
  const [id, key, slug, start, end] = line.split("|");
  const section = key.startsWith("cpt_") ? "cannabis_policy_topics" : "apis_policy_topics";
  return { id, key, slug, start, end, value: ['cet__' + section, key, id].join("||") };
});

function groupBatches() {
  const remaining = topics.filter(row => row.start === "1998-01-01" && row.end === "2025-01-01" &&
    row.key.startsWith("udr_"));
  const groups = Map.groupBy(topics.filter(row => !remaining.includes(row)), row => row.start + "/" + row.end);
  const batches = Array.from(groups.values()).flatMap(rows =>
    Array.from({ length: Math.ceil(rows.length / maxTopics) }, (_, i) =>
      rows.slice(i * maxTopics, (i + 1) * maxTopics))
  );
  // Smaller batches for the underage exports that took longer in the APIS form.
  const byId = new Map(remaining.map(row => [row.id, row]));
  batches.push(["41", "43", "44"].map(id => byId.get(id)),
    ["39", "40"].map(id => byId.get(id)), ["42"].map(id => byId.get(id)));
  if (batches.flat().length !== topics.length || batches.some(rows => rows.length > maxTopics)) {
    throw new Error("Batch plan does not cover the complete catalog.");
  }
  return batches;
}

function verifyArchive(path, rows) {
  const result = spawnSync(rscript, ["--vanilla", join(root, "verify-batch.R"), path,
    rows[0].start, rows[0].end, ...rows.map(row => row.slug)], { encoding: "utf8" });
  if (result.status !== 0) {
    throw new Error(result.error?.message || result.stderr.trim() || "APIS ZIP failed verification.");
  }
}

async function existing(path) {
  try {
    await access(path);
    return true;
  } catch (error) {
    if (error.code === "ENOENT") return false;
    throw error;
  }
}

async function checkLiveMenu(page) {
  const response = await page.goto(endpoint, { waitUntil: "domcontentloaded" });
  if (!response?.ok()) {
    throw new Error("The APIS form returned HTTP " + (response?.status() ?? "no response") +
      ". Use official browser exports if this environment cannot reach the form.");
  }
  const menu = page.getByRole("combobox", { name: "Policy Topic", exact: true }).first();
  await menu.waitFor({ timeout: 15000 });
  const live = await menu.evaluate(el => Array.from(el.options)
    .map(option => option.value).filter(value => value.startsWith("cet__")).sort());
  const expected = topics.map(row => row.value).sort();
  if (JSON.stringify(live) !== JSON.stringify(expected)) {
    throw new Error("APIS changed its topic menu. Review the coverage table and update the catalog.");
  }
}

async function download(page, rows, path) {
  await page.goto(endpoint, { waitUntil: "domcontentloaded" });
  const selectors = page.getByRole("combobox", { name: "Policy Topic", exact: true });
  for (let i = 0; i < rows.length; i++) {
    if (i > 0) await page.getByRole("button", { name: "Add Topic", exact: true }).click();
    const select = selectors.nth(i);
    await select.selectOption(rows[i].value);
    await select.and(page.locator("select:enabled")).waitFor();
  }
  await page.getByText("Policies in effect within a date range", { exact: true }).click();
  await page.getByRole("textbox", { name: "Date Start" }).fill(rows[0].start);
  await page.getByRole("textbox", { name: "Date End" }).fill(rows[0].end);
  const actual = await selectors.evaluateAll(elements => elements.map(el => el.value));
  if (JSON.stringify(actual) !== JSON.stringify(rows.map(row => row.value))) {
    throw new Error("APIS did not retain the selected topics.");
  }
  if (!await page.getByRole("radio", { name: /^Separate Files/ }).isChecked()) {
    await page.getByText(/^Separate Files/).click();
  }
  await page.getByRole("button", { name: "Create File for Download" }).click();
  const label = rows.length === 1 ? "topic" : "topics";
  const success = rows.length + " " + label + " exported successfully.";
  await page.getByText(success, { exact: true })
    .waitFor({ timeout: 120000 });
  const [file] = await Promise.all([
    page.waitForEvent("download", { timeout: 60000 }),
    page.getByRole("link", { name: "Download File", exact: true }).click()
  ]);
  await file.saveAs(path);
}

await mkdir(output, { recursive: true });
const manifestPath = join(output, "batch-manifest.json");
const manifest = [];
const plan = groupBatches();
let browser;
let page;
let failure;
try {
  if (!verifyOnly) {
    const { chromium } = await import("playwright");
    browser = await chromium.launch({ headless: process.env.APIS_HEADLESS === "1",
      ...(process.env.APIS_CHANNEL ? { channel: process.env.APIS_CHANNEL } : {}) });
    page = await browser.newPage({ acceptDownloads: true });
    page.setDefaultTimeout(15000);
    await checkLiveMenu(page);
  }
  for (const [index, rows] of plan.entries()) {
    const archive = "batch-" + String(index + 1).padStart(2, "0") + ".zip";
    const path = join(output, archive);
    const entry = { archive, topics: rows.map(row => row.key), start: rows[0].start, end: rows[0].end };
    manifest.push(entry);
    try {
      if (await existing(path)) {
        verifyArchive(path, rows);
      } else if (verifyOnly) {
        throw new Error("Missing " + archive);
      } else {
        const temporary = path + ".partial-" + process.pid;
        await download(page, rows, temporary);
        verifyArchive(temporary, rows);
        await rename(temporary, path);
      }
      entry.sha256 = createHash("sha256").update(await readFile(path)).digest("hex");
      entry.status = "verified";
      console.log(archive + ": " + rows.length + " verified topics");
    } catch (error) {
      entry.status = "failed";
      entry.error = error.message;
      failure ??= error;
      console.error(archive + ": " + error.message);
    }
    await writeFile(manifestPath, JSON.stringify(manifest, null, 2) + "\n");
  }
  if (failure) throw new Error("One or more APIS batches failed. Inspect the manifest and rerun.", { cause: failure });
} finally {
  await browser?.close();
}
