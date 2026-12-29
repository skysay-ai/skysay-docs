// Use a commit date only when its public MDX blob matches this exact build.
// A source-only deployment can supply a read-only public history. Never use
// checkout timestamps or guess dates for local edits or shallow boundaries.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";

const git = (...args) => execFileSync("git", args, { encoding: "utf8", timeout: 15000, stdio: ["ignore","pipe","ignore"] });
const references = {};
for (const name of readdirSync("content/docs")) {
  if (!name.endsWith(".mdx")) continue;
  const slug = name.slice(0, -4);
  const text = readFileSync("content/docs/" + name, "utf8").replace(/^\x60\x60\x60[^]*?^\x60\x60\x60/gm, "");
  references["/docs/" + slug] = [...text.matchAll(/\]\((\/docs\/[a-z0-9-]+)(?=[#?)])/g)].map(m => m[1]);
}
writeFileSync(".source/references.json", JSON.stringify(references));
const dates = {};
try {
  const log = process.env.DOCS_HISTORY_LOG
    ? readFileSync(process.env.DOCS_HISTORY_LOG, "utf8")
    : git("log", "--first-parent", "--no-renames", "--format=%ct %P", "--raw", "--no-abbrev", "--", "content/docs");
  let day;
  const seen = new Set();
  for (const line of log.split("\n")) {
    if (/^\d+ /.test(line)) {
      const [stamp, parent] = line.split(" ");
      day = parent && Number(stamp) * 1000 <= Date.now() ? new Date(Number(stamp) * 1000).toISOString().slice(0, 10) : null;
      continue;
    }
    const match = /^:\d+ \d+ [a-f0-9]{40} ([a-f0-9]{40}) \w\tcontent\/docs\/([a-z0-9-]+)\.mdx$/.exec(line);
    if (!match || seen.has(match[2])) continue;
    const [, id, slug] = match;
    seen.add(slug);
    const file = "content/docs/" + slug + ".mdx";
    if (!day || !existsSync(file)) continue;
    const body = readFileSync(file);
    const blob = createHash("sha1").update("blob " + body.length + "\0").update(body).digest("hex");
    if (blob === id) dates[slug === "index" ? "/docs" : "/docs/" + slug] = day;
  }
} catch {
  console.warn("No verified public history available for docs sitemap dates.");
}
writeFileSync(".source/content-dates.json", JSON.stringify(dates));
console.log("Verified dates for %d documents", Object.keys(dates).length);
