import { build } from "esbuild";
import { copyFileSync, mkdirSync, existsSync, readdirSync, statSync, rmSync } from "fs";
import { join, resolve, dirname } from "path";
import { fileURLToPath } from "url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const isDev = process.argv.includes("--watch") || process.argv.includes("--dev");
const isProd = !isDev;

const SRC = resolve(__dirname, "src");
const PUBLIC = resolve(__dirname, "public");
const DIST = resolve(__dirname, "dist");

const entries = {
  background: join(SRC, "background/index.ts"),
  content: join(SRC, "content/index.ts"),
  offscreen: join(SRC, "offscreen/index.ts"),
  "pcm-worklet": join(SRC, "offscreen/pcm-worklet.ts"),
  onboarding: join(SRC, "onboarding/index.tsx"),
  popup: join(SRC, "popup/index.tsx"),
  newtab: join(SRC, "newtab/index.tsx"),
  parent: join(SRC, "parent/index.tsx"),
  become: join(SRC, "become/index.tsx"),
  notebook: join(SRC, "notebook/index.tsx"),
};

function copyDir(src, dest) {
  if (!existsSync(src)) return;
  mkdirSync(dest, { recursive: true });
  for (const entry of readdirSync(src)) {
    const srcPath = join(src, entry);
    const destPath = join(dest, entry);
    if (statSync(srcPath).isDirectory()) copyDir(srcPath, destPath);
    else copyFileSync(srcPath, destPath);
  }
}

async function buildExtension() {
  if (existsSync(DIST)) rmSync(DIST, { recursive: true, force: true });
  mkdirSync(DIST, { recursive: true });

  copyFileSync(join(__dirname, "manifest.json"), join(DIST, "manifest.json"));
  copyDir(PUBLIC, DIST);

  const htmlFiles = [
    ["onboarding/onboarding.html", "onboarding.html"],
    ["popup/popup.html", "popup.html"],
    ["newtab/newtab.html", "newtab.html"],
    ["parent/parent.html", "parent.html"],
    ["become/become.html", "become.html"],
    ["offscreen/offscreen.html", "offscreen.html"],
    ["../notebook.html", "notebook.html"],
  ];
  for (const [srcRel, destName] of htmlFiles) {
    const srcPath = join(SRC, srcRel);
    if (existsSync(srcPath)) copyFileSync(srcPath, join(DIST, destName));
  }

  const buildPromises = Object.entries(entries).map(([name, entryPoint]) => {
    const outfile = join(DIST, `${name}.js`);
    return build({
      entryPoints: [entryPoint],
      bundle: true,
      outfile,
      platform: "browser",
      format: "esm",
      target: "chrome116",
      sourcemap: isDev,
      minify: isProd,
      treeShaking: true,
      legalComments: "none",
      define: {
        "process.env.NODE_ENV": isProd ? '"production"' : '"development"',
      },
      loader: {
        ".tsx": "tsx",
        ".ts": "ts",
        ".png": "file",
        ".jpg": "file",
        ".svg": "file",
        ".woff": "file",
        ".woff2": "file",
        ".ttf": "file",
      },
      alias: {
        "@shared": resolve(__dirname, "../shared/src"),
      },
    });
  });

  await Promise.all(buildPromises);
  console.log(`[rocket] Extension build complete (${isProd ? "production" : "dev"})`);
}

buildExtension().catch((e) => {
  console.error("[rocket] Build failed:", e);
  process.exit(1);
});
