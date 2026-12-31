#!/usr/bin/env node
// Gives each worktree its own port and remembers it in a shared JSON file.
// The caller holds a lock (lib/lock.sh) so two worktrees never allocate at once.
//
// Usage: port-alloc.cjs <allocations.json> <key> <rangeStart> <rangeEnd>
'use strict';

const fs = require('fs');
const path = require('path');

const [, , file, key, start, end] = process.argv;
if (!end) {
  console.error('usage: port-alloc.cjs <allocations.json> <key> <rangeStart> <rangeEnd>');
  process.exit(1);
}

let data = {};
try {
  data = JSON.parse(fs.readFileSync(file, 'utf8'));
} catch {
  // First allocation on this machine.
}

// Keys are worktree paths, optionally prefixed ("e2e:/path"). Drop entries
// whose worktree is gone so deleted worktrees don't hold ports forever.
for (const entry of Object.keys(data)) {
  const dir = entry.replace(/^[a-z0-9]+:(?=\/)/, '');
  if (path.isAbsolute(dir) && !fs.existsSync(dir)) delete data[entry];
}

if (!data[key]) {
  const used = new Set(Object.values(data));
  let port = Number(start);
  while (used.has(port)) port += 1;
  if (port > Number(end)) {
    console.error(`port-alloc: no free port in ${start}-${end}`);
    process.exit(1);
  }
  data[key] = port;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(data, null, 2));
}
console.log(data[key]);
