"use strict";

const fs = require("fs");
const path = require("path");

const root = path.resolve(__dirname, "..");
const files = [
  "manifest.json",
  "package.json",
  "src/browser-api.js",
  "src/background.js",
  "src/content.js",
  "src/popup.js"
];

for (const file of files) {
  const absolute = path.join(root, file);
  const source = fs.readFileSync(absolute, "utf8");

  if (file.endsWith(".json")) {
    JSON.parse(source);
  }

  if (file.endsWith(".js")) {
    new Function(source);
  }
}

console.log(`Checked ${files.length} files.`);
