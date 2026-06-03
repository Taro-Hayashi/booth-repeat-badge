"use strict";

const fs = require("fs");
const path = require("path");

const root = path.resolve(__dirname, "..");
const outDir = path.join(root, "dist", "firefox");
const srcOutDir = path.join(outDir, "src");

function copyFile(relativePath) {
  const source = path.join(root, relativePath);
  const destination = path.join(outDir, relativePath);
  fs.mkdirSync(path.dirname(destination), { recursive: true });
  fs.copyFileSync(source, destination);
}

fs.rmSync(outDir, { recursive: true, force: true });
fs.mkdirSync(srcOutDir, { recursive: true });

const manifest = JSON.parse(fs.readFileSync(path.join(root, "manifest.json"), "utf8"));
manifest.background = {
  scripts: ["src/background.js"]
};

fs.writeFileSync(path.join(outDir, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`);

[
  "LICENSE",
  "src/background.js",
  "src/browser-api.js",
  "src/content.css",
  "src/content.js",
  "src/popup.css",
  "src/popup.html",
  "src/popup.js",
  "icons/icon16.png",
  "icons/icon48.png",
  "icons/icon128.png"
].forEach(copyFile);

console.log(`Built Firefox extension in ${outDir}`);
