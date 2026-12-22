import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { resolve } from "node:path";
import { build } from "vite";

const ROOT = resolve(process.cwd());
const DIST_DIR = resolve(ROOT, "dist");
const OUT_DIR = resolve(ROOT, "dist-ext");
const EXT_DIR = resolve(ROOT, "extension");
const ZIP_PATH = resolve(ROOT, "BCSapp-chrome-ext.zip");

if (!existsSync(resolve(DIST_DIR, "index.html"))) {
  throw new Error("dist/index.html not found — run `npm run build` first.");
}

rmSync(OUT_DIR, { recursive: true, force: true });
mkdirSync(OUT_DIR, { recursive: true });
cpSync(DIST_DIR, OUT_DIR, { recursive: true });

// Bundle MV3 background service worker as a standalone ES module.
await build({
  configFile: false,
  logLevel: "info",
  build: {
    outDir: OUT_DIR,
    emptyOutDir: false,
    target: "es2022",
    minify: true,
    lib: {
      entry: resolve(EXT_DIR, "background.ts"),
      formats: ["es"],
      fileName: () => "background.js",
    },
  },
});

cpSync(resolve(EXT_DIR, "manifest.json"), resolve(OUT_DIR, "manifest.json"));
cpSync(resolve(EXT_DIR, "icons"), resolve(OUT_DIR, "icons"), { recursive: true });

// Validate manifest and required files.
const manifest = JSON.parse(readFileSync(resolve(OUT_DIR, "manifest.json"), "utf-8"));
if (manifest.manifest_version !== 3) {
  throw new Error(`Expected manifest_version 3, got ${manifest.manifest_version}`);
}

const requiredPaths = [
  "manifest.json",
  "index.html",
  "icon.png",
  manifest.background.service_worker,
  ...Object.values(manifest.icons),
  ...Object.values(manifest.action.default_icon),
  "data/dataset.json",
  "data/readings.json",
  "data/meta.json",
  "fonts/BoshiamySans.woff2",
  "fonts/BoshiamyRare.woff2",
  "fonts/BoshiamySymbols.woff2",
];
for (const rel of new Set(requiredPaths)) {
  const full = resolve(OUT_DIR, rel);
  if (!existsSync(full)) {
    throw new Error(`Missing required extension file: ${rel}`);
  }
}

// Create deterministic zip rooted at dist-ext/ contents.
rmSync(ZIP_PATH, { force: true });
execFileSync(
  "python3",
  [
    "-c",
    `
import pathlib, zipfile
out_dir = pathlib.Path(${JSON.stringify(OUT_DIR)})
zip_path = pathlib.Path(${JSON.stringify(ZIP_PATH)})
with zipfile.ZipFile(zip_path, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=6) as zf:
    for p in sorted(out_dir.rglob("*")):
        if p.is_file():
            zf.write(p, p.relative_to(out_dir).as_posix())
`,
  ],
  { stdio: "inherit" },
);

const zipBytes = statSync(ZIP_PATH).size;
console.log(
  `Built Chrome MV3 extension: dist-ext/ & BCSapp-chrome-ext.zip (${(zipBytes / (1024 * 1024)).toFixed(2)} MiB)`,
);
