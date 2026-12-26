#!/usr/bin/env python3
"""What each worktree of this repository really costs on disk, in MB.

    python3 scripts/dev/worktree-size.py [worktree ...]   (default: all of them)

"own" is what deleting the worktree would free. Files hard-linked from outside
it (see share-modules.mjs) are "shared" and counted once, in the last line.
"""
import os
import subprocess
import sys


def measure(root, skip, inodes):
    """Adds every file under root to inodes: {inode: [size, links, {part: links seen}]}."""
    stack = [(root, "source")]
    while stack:
        folder, part = stack.pop()
        inodes[os.lstat(folder).st_ino] = [os.lstat(folder).st_blocks * 512, 1, {part: 1}]
        for entry in os.scandir(folder):
            info = entry.stat(follow_symlinks=False)
            if entry.is_dir(follow_symlinks=False):
                if entry.path not in skip:
                    # Packages have dist folders of their own.
                    known = part == "source" or entry.name.startswith(".vite")
                    stack.append((entry.path, PARTS.get(entry.name, part) if known else part))
                continue
            seen = inodes.setdefault(info.st_ino, [info.st_blocks * 512, info.st_nlink, {}])[2]
            seen[part] = seen.get(part, 0) + 1


PARTS = {"node_modules": "packages", ".vite": "vite", ".vite-prerender": "vite", "dist": "dist", ".verify": "evidence", "test-results": "evidence"}
COLUMNS = ["own", "source", "packages", "vite", "dist", "evidence", "shared"]
listed = subprocess.run(["git", "worktree", "list", "--porcelain"], capture_output=True, text=True, check=True).stdout
trees = [line[9:] for line in listed.splitlines() if line.startswith("worktree ") and os.path.isdir(line[9:])]
shared_once = {}
print("".join(f"{name:>10}" for name in COLUMNS), " worktree")
for tree in [os.path.abspath(arg) for arg in sys.argv[1:]] or trees:
    inodes = {}
    measure(tree, set(trees) - {tree}, inodes)
    row = dict.fromkeys(COLUMNS, 0)
    for inode, (size, links, parts) in inodes.items():
        if sum(parts.values()) < links:
            row["shared"] += size
            shared_once[inode] = size
        else:
            row[next(iter(parts))] += size
            row["own"] += size
    print("".join(f"{row[name] / 1e6:10.0f}" for name in COLUMNS), f" {tree}")
print(f"shared files, counted once: {sum(shared_once.values()) / 1e6:.0f} MB")
