const { execSync } = require("child_process");
const fs = require("fs"), path = require("path");
const triple = "x86_64-pc-windows-msvc";
execSync(`cargo build --release -p fl-cli --target ${triple}`, { stdio: "inherit" });
const dir = path.join(__dirname, "..", "src-tauri", "binaries");
fs.mkdirSync(dir, { recursive: true });
fs.copyFileSync(path.join(__dirname, "..", "target", triple, "release", "forgeline.exe"), path.join(dir, `forgeline-${triple}.exe`));
