// npm runs this after every `npm ci` and `npm install`. In a Linux worktree it
// replaces the files npm just wrote with hard links to the same package in the
// snapshots install.sh keeps, so 835 MB of packages costs about 20 MB. Files are
// matched by the package's integrity hash, so different lockfiles still share
// what they have in common. CI, Vercel, macOS and plain clones skip it.
import { linkSync, lstatSync, readdirSync, readFileSync, renameSync, statSync, unlinkSync, utimesSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const STORE = join(homedir(), ".cache/debatelab-node-modules");
const HIDDEN_LOCK = "node_modules/.package-lock.json";

const packagesIn = (root) => JSON.parse(readFileSync(join(root, HIDDEN_LOCK), "utf8")).packages;

/** Files of one package, without the packages nested in its own node_modules. */
function* filesIn(dir, prefix = "") {
  for (const entry of readdirSync(join(dir, prefix), { withFileTypes: true })) {
    const path = join(prefix, entry.name);
    if (entry.isDirectory()) {
      if (entry.name !== "node_modules") yield* filesIn(dir, path);
    } else if (entry.isFile()) yield path;
  }
}

/**
 * Swaps the files of `dir` for links to the identical ones in `source`. The
 * integrity hash vouches for what npm unpacked. An install script may have
 * built or downloaded more (for another Node version, say), so the files of a
 * package that has one are compared byte by byte.
 */
function linkPackage(source, dir, hasInstallScript) {
  if (statSync(join(source, "package.json")).ino === statSync(join(dir, "package.json")).ino) return false;
  for (const file of filesIn(dir)) {
    const from = lstatSync(join(source, file), { throwIfNoEntry: false });
    const to = lstatSync(join(dir, file));
    if (!from?.isFile() || from.size !== to.size || (from.mode & 0o111) !== (to.mode & 0o111)) continue;
    if (hasInstallScript && !readFileSync(join(source, file)).equals(readFileSync(join(dir, file)))) continue;
    // Rename over the old file, so a process reading it never sees it missing.
    linkSync(join(source, file), join(dir, `${file}.share`));
    renameSync(join(dir, `${file}.share`), join(dir, file));
  }
  return true;
}

/** npm 10 installs the musl build of every native package next to the glibc one: 280 MB nothing here can load. */
function emptyMuslBuilds(packages) {
  if (!process.report.getReport().header.glibcVersionRuntime) return;
  for (const dir of Object.keys(packages).filter((path) => path.includes("musl"))) {
    const { libc } = JSON.parse(readFileSync(join(dir, "package.json"), "utf8"));
    if (libc?.join() !== "musl") continue;
    for (const file of filesIn(dir)) {
      if (lstatSync(join(dir, file)).size < 1e6) continue;
      const { mode } = lstatSync(join(dir, file));
      unlinkSync(join(dir, file));
      writeFileSync(join(dir, file), "", { mode });
    }
  }
}

function shareModules() {
  const packages = packagesIn(".");
  emptyMuslBuilds(packages);
  const shared = new Map();
  for (const name of readdirSync(STORE).filter((entry) => entry.startsWith("node"))) {
    for (const [path, { integrity }] of Object.entries(packagesIn(join(STORE, name)))) {
      if (integrity && !shared.has(integrity)) shared.set(integrity, join(STORE, name, path));
    }
  }
  let linked = 0;
  for (const [path, { integrity, hasInstallScript }] of Object.entries(packages)) {
    if (shared.has(integrity) && linkPackage(shared.get(integrity), path, hasInstallScript)) linked += 1;
  }
  // npm rescans the tree when a package folder is newer than this file.
  utimesSync(HIDDEN_LOCK, new Date(), new Date());
  console.log(`Shared ${linked} packages with other worktrees.`);
}

const isWorktree = statSync(".git", { throwIfNoEntry: false })?.isFile();
if (process.platform === "linux" && !process.env.CI && isWorktree && statSync(STORE, { throwIfNoEntry: false })) {
  try {
    shareModules();
  } catch (error) {
    // The install itself is complete; it only takes more disk.
    console.warn(`Packages not shared with other worktrees: ${error.message}`);
  }
}
