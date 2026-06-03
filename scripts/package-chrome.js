"use strict";

const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");

const root = path.resolve(__dirname, "..");
const packageJson = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
const outDir = path.join(root, "packages");
const outFile = path.join(outDir, `${packageJson.name}-chrome-${packageJson.version}.zip`);
const files = [
  "LICENSE",
  "manifest.json",
  "icons/icon16.png",
  "icons/icon48.png",
  "icons/icon128.png",
  "src/background.js",
  "src/browser-api.js",
  "src/content.css",
  "src/content.js",
  "src/popup.css",
  "src/popup.html",
  "src/popup.js"
];

fs.mkdirSync(outDir, { recursive: true });
fs.rmSync(outFile, { force: true });

const result = spawnSync("zip", ["-q", "-r", outFile, ...files], {
  cwd: root,
  stdio: "inherit"
});

if (result.status !== 0) {
  process.exit(result.status || 1);
}

console.log(`Created ${outFile}`);
