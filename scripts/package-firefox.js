"use strict";

const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");

const root = path.resolve(__dirname, "..");
const packageJson = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
const outDir = path.join(root, "packages");
const buildDir = path.join(root, "dist", "firefox");
const outFile = path.join(outDir, `${packageJson.name}-firefox-${packageJson.version}.zip`);

const buildResult = spawnSync("node", [path.join(root, "scripts", "build-firefox.js")], {
  cwd: root,
  stdio: "inherit"
});

if (buildResult.status !== 0) {
  process.exit(buildResult.status || 1);
}

fs.mkdirSync(outDir, { recursive: true });
fs.rmSync(outFile, { force: true });

const result = spawnSync("zip", ["-q", "-r", outFile, "."], {
  cwd: buildDir,
  stdio: "inherit"
});

if (result.status !== 0) {
  process.exit(result.status || 1);
}

console.log(`Created ${outFile}`);
