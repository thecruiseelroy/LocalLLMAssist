import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, "..", "..");

async function run(cmd, args, cwd = ROOT_DIR, timeout = 25000) {
  try {
    const { stdout, stderr } = await execFileAsync(cmd, args, { cwd, timeout });
    return { ok: true, stdout: stdout || "", stderr: stderr || "" };
  } catch (err) {
    return { ok: false, stdout: err.stdout || "", stderr: err.stderr || err.message };
  }
}

export function resolveSeagateBackupDir() {
  if (process.env.SEAGATE_BACKUP_DIR && fs.existsSync(path.dirname(process.env.SEAGATE_BACKUP_DIR))) {
    return process.env.SEAGATE_BACKUP_DIR;
  }
  if (os.platform() === "linux") {
    const candidates = [
      "/mnt/seagate/Universal-TV-Remote-Pi",
      "/media/seancraig/Seagate Backup Plus Drive/Universal-TV-Remote-Pi",
    ];
    for (const dir of candidates) {
      if (fs.existsSync(path.dirname(dir))) return dir;
    }
  }
  return null;
}

export async function backupToSeagate(reason = "auto") {
  if (os.platform() !== "linux") {
    return { ok: false, skipped: true, reason: "Seagate backup runs on Raspberry Pi Linux host" };
  }
  let targetDir = resolveSeagateBackupDir();
  if (!targetDir && fs.existsSync("/mnt/seagate")) {
    await run("sudo", ["mount", "-a"], ROOT_DIR, 10000);
    targetDir = resolveSeagateBackupDir();
  }
  if (!targetDir) {
    return { ok: false, error: "Seagate mount not found (/mnt/seagate)" };
  }
  try {
    fs.mkdirSync(targetDir, { recursive: true });
    const items = [
      "src",
      "public",
      "scripts",
      "tests",
      "data",
      "package.json",
      "package-lock.json",
      ".gitignore",
      ".env",
      ".env.example",
      "README-RASPBERRY-PI.md",
    ];
    for (const item of items) {
      const srcPath = path.join(ROOT_DIR, item);
      if (fs.existsSync(srcPath)) {
        await run("cp", ["-rf", srcPath, `${targetDir}/`], ROOT_DIR, 15000);
      }
    }
    // Mirror Active & Archived handoff plans into Seagate:/AI Assistant Plans/
    const seagateRoot = path.dirname(targetDir);
    const activeSrc = path.join(ROOT_DIR, "data", "plans", "active");
    const archiveSrc = path.join(ROOT_DIR, "data", "plans", "archive");
    const activeDst = path.join(seagateRoot, "AI Assistant Plans", "01 - Active & Pending");
    const archiveDst = path.join(seagateRoot, "AI Assistant Plans", "02 - Archive");
    fs.mkdirSync(activeDst, { recursive: true });
    fs.mkdirSync(archiveDst, { recursive: true });
    if (fs.existsSync(activeSrc)) {
      for (const f of fs.readdirSync(activeSrc)) {
        fs.copyFileSync(path.join(activeSrc, f), path.join(activeDst, f));
      }
    }
    if (fs.existsSync(archiveSrc)) {
      for (const f of fs.readdirSync(archiveSrc)) {
        fs.copyFileSync(path.join(archiveSrc, f), path.join(archiveDst, f));
      }
    }
    return { ok: true, targetDir, reason, timestamp: new Date().toISOString() };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

export async function backupToGithub(reason = "auto") {
  if (!fs.existsSync(path.join(ROOT_DIR, ".git"))) {
    return { ok: false, skipped: true, error: "Not a git repository" };
  }
  const addRes = await run("git", ["add", "-A"]);
  if (!addRes.ok) return { ok: false, error: addRes.stderr };

  const statusRes = await run("git", ["status", "--porcelain"]);
  let committed = false;
  if (statusRes.ok && statusRes.stdout.trim()) {
    const safeReason = String(reason || "auto").replace(/[^a-zA-Z0-9._ -]/g, "").slice(0, 48);
    const cRes = await run("git", ["commit", "-m", `chore(vega): auto-backup (${safeReason})`]);
    if (!cRes.ok && !cRes.stdout.includes("nothing to commit")) {
      return { ok: false, error: cRes.stderr || cRes.stdout };
    }
    committed = true;
  }

  const pushRes = await run("git", ["push", "origin", "main"], ROOT_DIR, 30000);
  if (!pushRes.ok) {
    return { ok: false, committed, error: pushRes.stderr || pushRes.stdout };
  }
  const hashRes = await run("git", ["rev-parse", "--short", "HEAD"]);
  return {
    ok: true,
    committed,
    commit: hashRes.ok ? hashRes.stdout.trim() : "",
    timestamp: new Date().toISOString(),
  };
}

export async function runFullBackup(reason = "auto") {
  const [seagate, github] = await Promise.all([
    backupToSeagate(reason),
    backupToGithub(reason),
  ]);
  return {
    ok: Boolean(seagate.ok || github.ok),
    reason,
    seagate,
    github,
    timestamp: new Date().toISOString(),
  };
}
