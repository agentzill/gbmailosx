#!/usr/bin/env node
// Renames the app everywhere in one step:  npm run rename -- "New Name"
// brand.json holds the current name, slug and bundle identifier; every file
// that has to spell them out literally is listed below.
import { readFileSync, writeFileSync } from "node:fs";

const FILES = [
  "brand.json", "package.json", "package-lock.json", "index.html", "README.md", "CONTRIBUTING.md", "SECURITY.md", "LICENSE",
  "docs/PROTOCOL.md", "docs/banner.svg", ".github/workflows/build-macos.yml",
  "src-tauri/Cargo.toml", "src-tauri/Cargo.lock", "src-tauri/tauri.conf.json", "src-tauri/src/main.rs", "src-tauri/src/session.rs",
];

const name = process.argv.slice(2).join(" ").trim();
if (!/^[A-Za-z][A-Za-z0-9 ]{1,30}$/.test(name)) {
  console.error('Usage: npm run rename -- "New Name"   (letters, digits and spaces)');
  process.exit(1);
}
const old = JSON.parse(readFileSync("brand.json", "utf8"));
const slug = name.toLowerCase().replace(/\s+/g, "-");
const next = { name, slug, identifier: "app." + slug.replace(/-/g, "") + ".desktop" };
const pairs = [
  [old.identifier, next.identifier],
  [old.slug.replace(/-/g, "_") + "_lib", slug.replace(/-/g, "_") + "_lib"],
  [old.name, next.name],
  [old.slug, next.slug],
];
let changed = 0;
for (const f of FILES) {
  let text;
  try { text = readFileSync(f, "utf8"); } catch { continue; }
  let out = text;
  for (const [a, b] of pairs) out = out.split(a).join(b);
  if (out !== text) { writeFileSync(f, out); changed++; console.log("updated", f); }
}
console.log(`Renamed ${old.name} → ${name} in ${changed} files. Run npm test && (cd src-tauri && cargo test) to verify.`);
