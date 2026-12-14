// src/host/index.ts
import { homedir } from "node:os";
import path11 from "node:path";

// src/shared/constants.ts
var API_PREFIX = "/api/dsh-plugin-manager";
var VERSION = "0.4.0";
var ROUTES = {
  list: `${API_PREFIX}/list`,
  read: `${API_PREFIX}/read`,
  browse: `${API_PREFIX}/browse`,
  workspaces: `${API_PREFIX}/workspaces`,
  setGlobal: `${API_PREFIX}/set-global`,
  setOverride: `${API_PREFIX}/set-override`,
  create: `${API_PREFIX}/create`,
  update: `${API_PREFIX}/update`,
  delete: `${API_PREFIX}/delete`,
  install: `${API_PREFIX}/install`,
  detect: `${API_PREFIX}/detect`,
  settings: `${API_PREFIX}/settings`,
  restore: `${API_PREFIX}/restore`,
  cleanup: `${API_PREFIX}/cleanup`,
  health: `${API_PREFIX}/health`
};
var SKILL_NAME_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
function isSkillName(value) {
  return typeof value === "string" && SKILL_NAME_RE.test(value);
}
var STATE_DIR_NAME = "dsh-plugin-manager";
var OVERRIDE_FILE_NAME = "overrides.json";
var SETTINGS_FILE_NAME = "settings.json";
var OVERRIDE_PROVIDER_NAME = "skill-manager-overrides";
var OVERRIDE_RANK = 50;
var JSON_BODY_MAX = 256 * 1024;
var INSTALL_BODY_MAX = 96 * 1024 * 1024;
var CONTENT_MAX = 64 * 1024;
var DESCRIPTION_MAX = 400;
var FOLDER_INSTALL_LIMITS = { maxFiles: 512, maxBytes: 32 * 1024 * 1024 };
var ZIP_LIMITS = { maxEntries: 4096, maxTotalBytes: 200 * 1024 * 1024, maxEntryBytes: 32 * 1024 * 1024 };
var DETECT_MAX_DEPTH = 4;
var DETECT_SKIP_DIRS = [
  ".git",
  ".hg",
  ".svn",
  "node_modules",
  ".trash",
  "dist",
  "build",
  ".next",
  "target",
  "vendor"
];

// src/host/frontmatter/parse.ts
function isNestedBlock(value) {
  return typeof value === "object" && value !== null && Array.isArray(value._block);
}
function unquote(raw) {
  const text = raw.trim();
  if (text.length >= 2) {
    const first = text[0];
    const last = text[text.length - 1];
    if (first === '"' && last === '"' || first === "'" && last === "'") {
      const inner = text.slice(1, -1);
      return first === '"' ? inner.replace(/\\"/g, '"').replace(/\\\\/g, "\\") : inner.replace(/''/g, "'");
    }
  }
  return text;
}
function splitKeyValue(line) {
  let inQuote = null;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (inQuote !== null) {
      if (ch === "\\" && inQuote === '"') {
        i += 1;
        continue;
      }
      if (ch === inQuote) inQuote = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      inQuote = ch;
      continue;
    }
    if (ch === ":") {
      const key = line.slice(0, i).trim();
      if (key === "") return void 0;
      return { key, value: line.slice(i + 1).trim() };
    }
  }
  return void 0;
}
function parseYamlBlock(lines) {
  const data = {};
  let index = 0;
  while (index < lines.length) {
    const line = lines[index];
    if (line.trim() === "" || line.trimStart().startsWith("#")) {
      index += 1;
      continue;
    }
    const pair = splitKeyValue(line);
    if (pair === void 0) {
      index += 1;
      continue;
    }
    if (pair.value === "") {
      const children = [];
      let cursor = index + 1;
      while (cursor < lines.length) {
        const child = lines[cursor];
        if (child.trim() === "") {
          cursor += 1;
          continue;
        }
        if (!/^\s/.test(child)) break;
        const childPair = splitKeyValue(child.trim());
        if (childPair !== void 0) children.push([childPair.key, unquote(childPair.value)]);
        cursor += 1;
      }
      if (children.length > 0) {
        const block = { _block: children };
        data[pair.key] = block;
        index = cursor;
        continue;
      }
      data[pair.key] = "";
      index += 1;
      continue;
    }
    data[pair.key] = unquote(pair.value);
    index += 1;
  }
  return data;
}
function locateFences(lines) {
  const first = lines[0];
  if (first === void 0 || first.trim() !== "---") return void 0;
  for (let i = 1; i < lines.length; i += 1) {
    if (lines[i].trim() === "---") return { start: 0, end: i };
  }
  return void 0;
}
function parseFrontmatter(text) {
  const source = typeof text === "string" ? text : "";
  const bom = source.startsWith("\uFEFF");
  const cleaned = bom ? source.slice(1) : source;
  const eol = cleaned.includes("\r\n") ? "\r\n" : "\n";
  const lines = cleaned.split(/\r?\n/);
  const range = locateFences(lines);
  if (range === void 0) {
    return { data: {}, body: source, hasFrontmatter: false };
  }
  const yamlLines = lines.slice(range.start + 1, range.end);
  let data = {};
  try {
    const parsed = parseYamlBlock(yamlLines);
    if (typeof parsed === "object" && parsed !== null) data = parsed;
  } catch {
    data = {};
  }
  const body = lines.slice(range.end + 1).join(eol);
  return { data, body, hasFrontmatter: true };
}

// src/host/frontmatter/serialize.ts
var MODEL_INVOCATION_KEY = "disable-model-invocation";
var USER_INVOCATION_KEY = "user-invocable";
function parseBoolean(value) {
  if (typeof value === "boolean") return value;
  if (typeof value === "number") return value === 1 ? true : value === 0 ? false : void 0;
  if (typeof value !== "string") return void 0;
  const text = value.trim().toLowerCase();
  if (text === "true" || text === "yes" || text === "on" || text === "1") return true;
  if (text === "false" || text === "no" || text === "off" || text === "0") return false;
  return void 0;
}
function invocationOf(data) {
  const modelRaw = parseBoolean(data[MODEL_INVOCATION_KEY]);
  const userRaw = parseBoolean(data[USER_INVOCATION_KEY]);
  const modelKeyPresent = data[MODEL_INVOCATION_KEY] !== void 0 && data[MODEL_INVOCATION_KEY] !== "";
  const userKeyPresent = data[USER_INVOCATION_KEY] !== void 0 && data[USER_INVOCATION_KEY] !== "";
  const valid = !(modelKeyPresent && modelRaw === void 0) && !(userKeyPresent && userRaw === void 0);
  return {
    // `disable-model-invocation: true` means NOT model-invocable.
    modelInvocable: modelRaw === void 0 ? true : modelRaw !== true,
    userInvocable: userRaw === void 0 ? true : userRaw,
    valid
  };
}
function renderScalar(value) {
  if (value === "") return '""';
  const needsQuote = /^[\s]|[\s]$|[:#]|^[-?]|^["'{}[\],&*!|>%@`]/.test(value);
  if (!needsQuote) return value;
  return `"${value.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
}
function renderBlock(block) {
  return block._block.map(
    ([key, value]) => `  ${key}: ${renderScalar(value)}`
  );
}
function serializeFrontmatter(doc) {
  const entries = Object.entries(doc.data);
  if (!doc.hasFrontmatter && entries.length === 0) return doc.body;
  const lines = ["---"];
  for (const [key, value] of entries) {
    if (isNestedBlock(value)) {
      lines.push(`${key}:`);
      lines.push(...renderBlock(value));
      continue;
    }
    if (typeof value === "boolean") {
      lines.push(`${key}: ${value ? "true" : "false"}`);
      continue;
    }
    if (typeof value === "number") {
      lines.push(`${key}: ${value}`);
      continue;
    }
    lines.push(`${key}: ${renderScalar(String(value ?? ""))}`);
  }
  lines.push("---", "");
  return `${lines.join("\n")}${doc.body}`;
}
function withModelInvocation(text, enabled) {
  const source = typeof text === "string" ? text : "";
  const desired = enabled ? "false" : "true";
  const eol = source.includes("\r\n") ? "\r\n" : "\n";
  const lines = source.split(/\r?\n/);
  if (lines[0] === void 0 || lines[0].trim() !== "---") {
    return ["---", `${MODEL_INVOCATION_KEY}: ${desired}`, "---", ""].join(eol) + source;
  }
  let close = -1;
  for (let i = 1; i < lines.length; i += 1) {
    if (lines[i].trim() === "---") {
      close = i;
      break;
    }
  }
  if (close === -1) return source;
  const keyPattern = new RegExp(`^(\\s*)${MODEL_INVOCATION_KEY}\\s*:`);
  let lastTopLevel = 0;
  let replaced = false;
  for (let i = 1; i < close; i += 1) {
    const line = lines[i];
    if (/^\S/.test(line) && line.trim() !== "") lastTopLevel = i;
    const match = keyPattern.exec(line);
    if (match === null) continue;
    lines[i] = `${match[1]}${MODEL_INVOCATION_KEY}: ${desired}`;
    replaced = true;
    break;
  }
  if (!replaced) {
    lines.splice(lastTopLevel + 1, 0, `${MODEL_INVOCATION_KEY}: ${desired}`);
  }
  return lines.join(eol);
}

// src/host/catalog.ts
import { stat as stat3 } from "node:fs/promises";
import path5 from "node:path";

// src/shared/types.ts
var SOURCE_RANK = {
  "workspace-dsh": 100,
  "workspace-agents": 200,
  "custom": 300,
  "global-dsh": 400,
  "global-agents": 500,
  builtin: 600,
  extension: 250
};
var SOURCE_CATEGORY = {
  "workspace-dsh": "workspace",
  "workspace-agents": "workspace",
  custom: "global",
  "global-dsh": "global",
  "global-agents": "global",
  builtin: "builtin",
  extension: "extension"
};
function isSkillSource(value) {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(SOURCE_RANK, value);
}

// src/host/enablement/resolve.ts
function resolveEnablement(input) {
  const { row } = input;
  const override = input.override ?? "default";
  const globalEnabled = row.modelInvocable;
  let effectiveEnabled;
  if (override === "enabled") effectiveEnabled = true;
  else if (override === "disabled") effectiveEnabled = false;
  else effectiveEnabled = globalEnabled;
  const effectiveUserInvocable = override === "enabled" ? true : override === "disabled" ? false : row.userInvocable;
  const fileWritable = row.hasFile && !row.linked;
  const overrideWritable = override === "disabled" || row.hasFile;
  let reason = null;
  if (!overrideWritable) reason = "providerBacked";
  else if (!row.hasFile) reason = "noFile";
  return {
    override,
    effectiveEnabled,
    userOnly: !effectiveEnabled && effectiveUserInvocable,
    fileWritable,
    overrideWritable,
    reason
  };
}
function decorateRow(row, resolved) {
  return {
    ...row,
    globalModelInvocable: row.modelInvocable,
    globalUserInvocable: row.userInvocable,
    override: resolved.override,
    effectiveEnabled: resolved.effectiveEnabled,
    userOnly: resolved.userOnly,
    fileWritable: resolved.fileWritable,
    overrideWritable: resolved.overrideWritable,
    reason: resolved.reason,
    // Only the catalog rebuilds a row from a leftover record.
    orphaned: false
  };
}

// src/host/scan/merge.ts
var CATEGORY_ORDER = ["workspace", "extension", "global", "builtin"];
function compareRows(a, b) {
  const byCategory = CATEGORY_ORDER.indexOf(a.category) - CATEGORY_ORDER.indexOf(b.category);
  if (byCategory !== 0) return byCategory;
  const byName = a.name.localeCompare(b.name);
  if (byName !== 0) return byName;
  return a.rank - b.rank;
}
function fromProvided(provided) {
  return {
    name: provided.name,
    description: provided.description,
    whenToUse: provided.whenToUse,
    path: provided.path,
    dir: provided.dir,
    source: provided.source,
    category: SOURCE_CATEGORY[provided.source] ?? "builtin",
    rank: SOURCE_RANK[provided.source] ?? 600,
    provider: provided.provider,
    hasFile: provided.path !== null,
    linked: false,
    modelInvocable: provided.modelInvocable,
    userInvocable: provided.userInvocable,
    workspaceRoot: null,
    workspaceName: null,
    shadowedBy: null,
    root: null
  };
}
function mergeRows(input) {
  const collected = [...input.scanned];
  for (const provided of input.provided ?? []) collected.push(fromProvided(provided));
  const winnerByName = /* @__PURE__ */ new Map();
  for (const row of collected) {
    const current = winnerByName.get(row.name);
    if (current === void 0 || row.rank < current.rank) winnerByName.set(row.name, row);
  }
  const merged = collected.map((row) => {
    const winner = winnerByName.get(row.name);
    const shadowedBy = winner !== void 0 && winner !== row ? winner.source : null;
    return { ...row, shadowedBy };
  });
  merged.sort(compareRows);
  return merged;
}

// src/host/scan/roots.ts
import path from "node:path";
function makeSpec(source, root, workspaceRoot) {
  return {
    source,
    category: SOURCE_CATEGORY[source],
    rank: SOURCE_RANK[source],
    root: path.resolve(root),
    workspaceRoot
  };
}
function resolveRoots(input) {
  const specs = [];
  const seen = /* @__PURE__ */ new Set();
  const push = (spec) => {
    const key = `${spec.source}\0${spec.root}`;
    if (seen.has(key)) return;
    seen.add(key);
    specs.push(spec);
  };
  if (input.workspaceRoot !== null && input.workspaceRoot !== "") {
    push(makeSpec("workspace-dsh", path.join(input.workspaceRoot, ".dsh", "skills"), input.workspaceRoot));
    push(makeSpec("workspace-agents", path.join(input.workspaceRoot, ".agents", "skills"), input.workspaceRoot));
  }
  for (const dir of input.customSkillDirs) {
    if (typeof dir !== "string" || dir.trim() === "") continue;
    push(makeSpec("custom", dir.trim(), null));
  }
  if (input.dshHome !== null && input.dshHome !== "") {
    push(makeSpec("global-dsh", path.join(input.dshHome, "skills"), null));
  }
  if (input.agentsHome !== null && input.agentsHome !== "") {
    push(makeSpec("global-agents", path.join(input.agentsHome, "skills"), null));
  }
  specs.sort((a, b) => a.rank - b.rank || a.root.localeCompare(b.root));
  return specs;
}
async function resolveProjectRoot(workspaceRoot) {
  if (typeof workspaceRoot !== "string" || workspaceRoot === "") return "";
  const { stat: stat9 } = await import("node:fs/promises");
  const start = path.resolve(workspaceRoot);
  const exists = async (candidate) => {
    try {
      await stat9(candidate);
      return true;
    } catch {
      return false;
    }
  };
  let cursor = start;
  for (let depth = 0; depth < 64; depth += 1) {
    if (await exists(path.join(cursor, ".git"))) return cursor;
    const parent = path.dirname(cursor);
    if (parent === cursor) break;
    cursor = parent;
  }
  return start;
}

// src/host/scan/scan-root.ts
import { lstat, readdir, readFile, stat } from "node:fs/promises";
import path2 from "node:path";
var SKILL_FILE = "SKILL.md";
var SCAN_CONCURRENCY = 24;
function oneLine(value) {
  if (typeof value !== "string") return "";
  return value.replace(/\s+/g, " ").trim();
}
function truncate(value, limit) {
  if (value.length <= limit) return value;
  return `${value.slice(0, Math.max(0, limit - 3))}...`;
}
async function readInstruction(instructionPath, name2, dir, spec, linked) {
  let text;
  try {
    text = await readFile(instructionPath, "utf8");
  } catch (error) {
    return { warning: `Cannot read ${instructionPath}: ${describeError(error)}` };
  }
  const parsed = parseFrontmatter(text);
  const description = oneLine(parsed.data["description"]);
  if (description === "") {
    return { warning: `Skipping ${instructionPath}: frontmatter description is missing or empty` };
  }
  const invocation = invocationOf(parsed.data);
  if (!invocation.valid) {
    return {
      warning: `Skipping ${instructionPath}: unreadable disable-model-invocation or user-invocable value`
    };
  }
  const whenToUseRaw = oneLine(parsed.data["whenToUse"]);
  return {
    row: {
      name: name2,
      description: truncate(description, DESCRIPTION_MAX),
      whenToUse: whenToUseRaw === "" ? null : truncate(whenToUseRaw, DESCRIPTION_MAX),
      path: instructionPath,
      dir,
      source: spec.source,
      category: spec.category,
      rank: spec.rank,
      provider: "filesystem",
      hasFile: true,
      // Taken from the directory entry instead of resolving the path: `readdir`
      // already reports whether the entry is a link, so a per-file `realpath`
      // only cost a syscall per skill to learn what was already known.
      linked,
      modelInvocable: invocation.modelInvocable,
      userInvocable: invocation.userInvocable,
      workspaceRoot: spec.workspaceRoot,
      workspaceName: spec.workspaceRoot === null ? null : path2.basename(spec.workspaceRoot),
      shadowedBy: null,
      root: spec.root
    }
  };
}
async function frontmatterName(instructionPath) {
  try {
    const parsed = parseFrontmatter(await readFile(instructionPath, "utf8"));
    const value = parsed.data["name"];
    return typeof value === "string" ? value.trim() : "";
  } catch {
    return "";
  }
}
async function isDirectory(absolute, linked) {
  try {
    const info = linked ? await stat(absolute) : await lstat(absolute);
    return info.isDirectory();
  } catch {
    return false;
  }
}
async function scanEntry(spec, entry) {
  if (entry.name.startsWith(".")) return void 0;
  const absolute = path2.join(spec.root, entry.name);
  const link = entry.isSymbolicLink();
  try {
    if (entry.isDirectory() || link) {
      if (!await isDirectory(absolute, true)) return void 0;
      const instructionPath = path2.join(absolute, SKILL_FILE);
      let name2 = entry.name;
      if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(name2)) {
        const declared = await frontmatterName(instructionPath);
        if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(declared)) {
          return { warning: `Skipping ${instructionPath}: "${entry.name}" is not a valid kebab-case skill name` };
        }
        name2 = declared;
      }
      const info = await stat(instructionPath).catch(() => void 0);
      if (info === void 0 || !info.isFile()) return void 0;
      return await readInstruction(instructionPath, name2, absolute, spec, link);
    }
    if (entry.isFile() && /\.md$/i.test(entry.name)) {
      const bare = entry.name.replace(/\.md$/i, "");
      if (bare.toLowerCase() === "skill") return void 0;
      if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(bare)) {
        return { warning: `Skipping ${absolute}: "${bare}" is not a valid kebab-case skill name` };
      }
      return await readInstruction(absolute, bare, null, spec, false);
    }
    return void 0;
  } catch (error) {
    return { warning: `Cannot scan ${absolute}: ${describeError(error)}` };
  }
}
async function scanRoot(spec) {
  const rows = [];
  const warnings = [];
  let entries;
  try {
    entries = await readdir(spec.root, { withFileTypes: true });
  } catch (error) {
    if (!isMissing(error)) warnings.push(`Cannot read skill root ${spec.root}: ${describeError(error)}`);
    return { rows, warnings };
  }
  const results = new Array(entries.length);
  let cursor = 0;
  const worker = async () => {
    for (; ; ) {
      const index = cursor;
      cursor += 1;
      if (index >= entries.length) return;
      const entry = entries[index];
      if (entry === void 0) continue;
      results[index] = await scanEntry(spec, entry);
    }
  };
  const workers = Math.min(SCAN_CONCURRENCY, entries.length);
  await Promise.all(Array.from({ length: workers }, () => worker()));
  for (const result of results) {
    if (result === void 0) continue;
    if ("row" in result) rows.push(result.row);
    else warnings.push(result.warning);
  }
  return { rows, warnings };
}
function isMissing(error) {
  return typeof error === "object" && error !== null && error.code === "ENOENT";
}
function describeError(error) {
  if (error instanceof Error) return error.message;
  return String(error);
}

// src/host/store/override-store.ts
import { readFile as readFile2, realpath, stat as stat2 } from "node:fs/promises";
import path4 from "node:path";

// src/host/store/atomic.ts
import { mkdir, open, rename, unlink } from "node:fs/promises";
import path3 from "node:path";
async function writeDocumentAtomic(filePath, payload) {
  const directory = path3.dirname(filePath);
  await mkdir(directory, { recursive: true });
  const temp = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  const handle = await open(temp, "w");
  try {
    await handle.writeFile(payload, "utf8");
    await handle.sync();
  } finally {
    await handle.close();
  }
  try {
    await rename(temp, filePath);
  } catch (error) {
    await unlink(temp).catch(() => void 0);
    throw error;
  }
}

// src/host/store/override-store.ts
var FORMAT_VERSION = 2;
var MAX_FILE_BYTES = 4 * 1024 * 1024;
function memoryOf(record) {
  const out = {};
  if (typeof record.description === "string" && record.description !== "") out["description"] = record.description;
  if (typeof record.whenToUse === "string" && record.whenToUse !== "") out["whenToUse"] = record.whenToUse;
  if (typeof record.provider === "string" && record.provider !== "") out["provider"] = record.provider;
  if (typeof record.path === "string" && record.path !== "") out["path"] = record.path;
  if (isSkillSource(record.source)) out["source"] = record.source;
  return out;
}
function normalizeWorkspaceRoot(workspaceRoot) {
  if (typeof workspaceRoot !== "string") return "";
  const trimmed = workspaceRoot.trim();
  if (trimmed === "") return "";
  let resolved;
  try {
    resolved = path4.resolve(trimmed);
  } catch {
    resolved = trimmed;
  }
  const unified = resolved.replace(/\\/g, "/").replace(/\/+$/, "");
  return process.platform === "win32" ? unified.toLowerCase() : unified;
}
async function canonicalWorkspaceRoot(workspaceRoot) {
  try {
    return normalizeWorkspaceRoot(await realpath(path4.resolve(workspaceRoot)));
  } catch {
    return normalizeWorkspaceRoot(workspaceRoot);
  }
}
function recordKey(workspaceRoot, name2) {
  return `${normalizeWorkspaceRoot(workspaceRoot)}\0${name2}`;
}
var OverrideStore = class {
  filePath;
  records = /* @__PURE__ */ new Map();
  /** Workspace-level bookkeeping, keyed by the normalized root. */
  rootRecords = /* @__PURE__ */ new Map();
  /**
   * Spellings that resolved to a canonical root.
   *
   * The lookup path is synchronous, so the async resolution happens on load and
   * on every write, and the answer is remembered here; a fresh spelling only
   * needs one async entry point (catalog build, provider list, route write) to be
   * recognized afterwards.
   */
  aliases = /* @__PURE__ */ new Map();
  /** Entries that load collapsed because they described the same override. */
  collapsedCount = 0;
  loaded = false;
  lastError = null;
  /** Serializes writes so two concurrent toggles cannot interleave. */
  queue = Promise.resolve();
  /**
   * @param options.filePath - where the durable document lives; null keeps it memory-only.
   */
  constructor(options) {
    this.filePath = options.filePath;
  }
  /** The most recent load or write problem, for diagnostics. */
  get error() {
    return this.lastError;
  }
  /**
   * How many duplicate entries the last load collapsed.
   *
   * The map key normalizes the workspace root, so two entries written with
   * different spellings become one; tracking the difference surfaces that in the
   * cleanup report instead of silently discarding the data.
   */
  get collapsed() {
    return this.collapsedCount;
  }
  /**
   * Read the durable document into memory. Idempotent.
   *
   * @returns resolves when the in-memory view matches disk (or an empty view on failure).
   */
  async load() {
    if (this.loaded) return;
    this.loaded = true;
    if (this.filePath === null) return;
    let text;
    try {
      const info = await stat2(this.filePath);
      if (info.size > MAX_FILE_BYTES) {
        this.lastError = `overrides file is too large (${info.size} bytes)`;
        return;
      }
      text = await readFile2(this.filePath, "utf8");
    } catch (error) {
      if (isMissing2(error)) return;
      this.lastError = messageOf(error);
      return;
    }
    const parsed = parseDocument(text);
    this.records.clear();
    this.aliases.clear();
    const canonicalOf = async (root) => {
      const base = normalizeWorkspaceRoot(root);
      const known = this.aliases.get(base);
      if (known !== void 0) return known;
      const canonical = await canonicalWorkspaceRoot(root);
      this.aliases.set(base, canonical);
      return canonical;
    };
    for (const record of parsed.records) {
      const canonical = await canonicalOf(record.workspaceRoot);
      this.records.set(recordKey(canonical, record.name), record);
    }
    this.collapsedCount = Math.max(0, parsed.records.length - this.records.size);
    this.rootRecords.clear();
    for (const root of parsed.roots) {
      const canonical = await canonicalOf(root.root);
      if (!this.hasRecordsFor(canonical)) continue;
      const existing = this.rootRecords.get(canonical);
      this.rootRecords.set(canonical, existing === void 0 ? root : mergeRoots(existing, root));
    }
  }
  /**
   * Read one override.
   *
   * @param workspaceRoot - the workspace in view.
   * @param name - the skill name.
   * @returns the override value, or undefined when none is recorded.
   */
  get(workspaceRoot, name2) {
    return this.records.get(recordKey(this.keyFor(workspaceRoot), name2))?.value;
  }
  /** Canonical key for a spelling, when one has already been resolved. */
  keyFor(workspaceRoot) {
    const base = normalizeWorkspaceRoot(workspaceRoot);
    return this.aliases.get(base) ?? base;
  }
  /**
   * Resolve a spelling to its canonical key and remember the mapping.
   *
   * @param workspaceRoot - the spelling to resolve.
   */
  async canonicalKey(workspaceRoot) {
    const base = normalizeWorkspaceRoot(workspaceRoot);
    const known = this.aliases.get(base);
    if (known !== void 0) return known;
    const canonical = await canonicalWorkspaceRoot(workspaceRoot);
    this.aliases.set(base, canonical);
    return canonical;
  }
  /**
   * Record, change or clear one override.
   *
   * @param workspaceRoot - the workspace the override belongs to.
   * @param name - the skill name.
   * @param value - `default` clears the record; both directions are idempotent.
   */
  async set(workspaceRoot, name2, value, memory = {}) {
    const run = async () => {
      const canonical = await this.canonicalKey(workspaceRoot);
      const key = recordKey(canonical, name2);
      if (value === "default") {
        if (!this.records.delete(key)) return;
        if (!this.hasRecordsFor(canonical)) this.rootRecords.delete(canonical);
      } else {
        const existing = this.records.get(key);
        if (existing !== void 0 && existing.value === value) {
          const merged = { ...existing, ...withoutUndefined(memory) };
          if (JSON.stringify(merged) === JSON.stringify(existing)) return;
          this.records.set(key, merged);
          await this.flush();
          return;
        }
        this.records.set(key, {
          // The key is canonical; the stored spelling stays human-readable.
          workspaceRoot: path4.resolve(workspaceRoot),
          name: name2,
          value,
          ...withoutUndefined(memory)
        });
      }
      await this.flush();
    };
    const next = this.queue.then(run, run);
    this.queue = next.then(() => void 0, () => void 0);
    return next;
  }
  /**
   * Full override records for one workspace, including the remembered metadata
   * the catalog needs to rebuild a row that its own override has hidden.
   *
   * @param workspaceRoot - the workspace to filter by.
   * @returns the matching records, empty when nothing is recorded.
   */
  recordsFor(workspaceRoot) {
    const wanted = this.keyFor(workspaceRoot);
    const result = [];
    for (const record of this.records.values()) {
      if (this.keyFor(record.workspaceRoot) !== wanted) continue;
      result.push(record);
    }
    return result;
  }
  /**
   * Every override, for diagnostics and the provider.
   *
   * @returns the recorded overrides in insertion order.
   */
  all() {
    return [...this.records.values()];
  }
  /** Every root with recorded bookkeeping. */
  roots() {
    return [...this.rootRecords.values()];
  }
  /** The bookkeeping for one workspace, when it has any. */
  rootOf(workspaceRoot) {
    return this.rootRecords.get(this.keyFor(workspaceRoot));
  }
  /**
   * Change one root's bookkeeping and persist it.
   *
   * @param workspaceRoot - the workspace the record belongs to.
   * @param patch - fields to set; a null member clears the field.
   */
  async updateRoot(workspaceRoot, patch) {
    await this.runQueued(async () => {
      const key = await this.canonicalKey(workspaceRoot);
      const current = this.rootRecords.get(key);
      const base = current ?? { root: path4.resolve(workspaceRoot) };
      const next = applyRootPatch(base, patch);
      if (current !== void 0 && JSON.stringify(next) === JSON.stringify(current)) return;
      this.rootRecords.set(key, next);
      await this.flush();
    });
  }
  /**
   * Drop one workspace's overrides and bookkeeping.
   *
   * @param workspaceRoot - the workspace to forget.
   */
  async deleteRoot(workspaceRoot) {
    await this.runQueued(async () => {
      const wanted = await this.canonicalKey(workspaceRoot);
      let changed = false;
      for (const [key, record] of [...this.records]) {
        if (this.keyFor(record.workspaceRoot) !== wanted) continue;
        this.records.delete(key);
        changed = true;
      }
      if (this.rootRecords.delete(wanted)) changed = true;
      if (changed) await this.flush();
    });
  }
  /** Run one mutation inside the serialized write chain. */
  async runQueued(run) {
    const next = this.queue.then(run, run);
    this.queue = next.then(
      () => void 0,
      () => void 0
    );
    await next;
  }
  /** Whether any override is recorded for a root. */
  hasRecordsFor(workspaceRoot) {
    const wanted = this.keyFor(workspaceRoot);
    for (const record of this.records.values()) {
      if (this.keyFor(record.workspaceRoot) === wanted) return true;
    }
    return false;
  }
  /**
   * Overrides that apply to one workspace.
   *
   * @param workspaceRoot - the workspace to filter by.
   * @returns a name → value map, empty when nothing is recorded.
   */
  entriesFor(workspaceRoot) {
    const wanted = this.keyFor(workspaceRoot);
    const result = /* @__PURE__ */ new Map();
    for (const record of this.records.values()) {
      if (this.keyFor(record.workspaceRoot) !== wanted) continue;
      result.set(record.name, record.value);
    }
    return result;
  }
  /** Write the current view to disk atomically: temp file, fsync, rename. */
  async flush() {
    if (this.filePath === null) return;
    const document = {
      version: FORMAT_VERSION,
      overrides: [...this.records.values()].map((record) => ({
        workspaceRoot: record.workspaceRoot,
        name: record.name,
        value: record.value,
        ...memoryOf(record)
      })),
      roots: [...this.rootRecords.values()]
    };
    const payload = `${JSON.stringify(document, null, 2)}
`;
    await writeDocumentAtomic(this.filePath, payload);
  }
};
function parseDocument(text) {
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { records: [], roots: [] };
  }
  if (typeof parsed !== "object" || parsed === null) return { records: [], roots: [] };
  const document = parsed;
  const records = [];
  for (const entry of Array.isArray(document.overrides) ? document.overrides : []) {
    if (typeof entry !== "object" || entry === null) continue;
    const {
      workspaceRoot,
      name: name2,
      value,
      description,
      whenToUse,
      provider,
      path: skillPath,
      source
    } = entry;
    if (typeof workspaceRoot !== "string" || workspaceRoot === "") continue;
    if (typeof name2 !== "string" || name2 === "") continue;
    if (value !== "enabled" && value !== "disabled") continue;
    records.push({
      workspaceRoot,
      name: name2,
      value,
      ...typeof description === "string" && description !== "" ? { description } : {},
      ...typeof whenToUse === "string" && whenToUse !== "" ? { whenToUse } : {},
      ...typeof provider === "string" && provider !== "" ? { provider } : {},
      ...typeof skillPath === "string" && skillPath !== "" ? { path: skillPath } : {},
      ...isSkillSource(source) ? { source } : {}
    });
  }
  const roots = [];
  for (const entry of Array.isArray(document.roots) ? document.roots : []) {
    if (typeof entry !== "object" || entry === null) continue;
    const { root, workspaceId, title, registeredAt, retiredAt, promptedAt } = entry;
    if (typeof root !== "string" || root === "") continue;
    roots.push({
      root,
      ...typeof workspaceId === "string" && workspaceId !== "" ? { workspaceId } : {},
      ...typeof title === "string" && title !== "" ? { title } : {},
      ...isStamp(registeredAt) ? { registeredAt } : {},
      ...isStamp(retiredAt) ? { retiredAt } : {},
      ...isStamp(promptedAt) ? { promptedAt } : {}
    });
  }
  return { records, roots };
}
function isStamp(value) {
  return typeof value === "number" && Number.isFinite(value) && value > 0;
}
function applyRootPatch(base, patch) {
  const next = { ...base };
  for (const [field, value] of Object.entries(patch)) {
    if (value === null) delete next[field];
    else if (value !== void 0) next[field] = value;
  }
  return next;
}
function mergeRoots(a, b) {
  const latest = (x, y) => x === void 0 ? y : y === void 0 ? x : Math.max(x, y);
  const earliest = (x, y) => x === void 0 ? y : y === void 0 ? x : Math.min(x, y);
  const registeredAt = earliest(a.registeredAt, b.registeredAt);
  const retiredAt = latest(a.retiredAt, b.retiredAt);
  const promptedAt = latest(a.promptedAt, b.promptedAt);
  const title = a.title ?? b.title;
  return {
    root: a.root,
    ...title !== void 0 ? { title } : {},
    ...registeredAt !== void 0 ? { registeredAt } : {},
    ...retiredAt !== void 0 ? { retiredAt } : {},
    ...promptedAt !== void 0 ? { promptedAt } : {}
  };
}
function withoutUndefined(memory) {
  const out = {};
  if (typeof memory.description === "string" && memory.description !== "") out["description"] = memory.description;
  if (typeof memory.whenToUse === "string" && memory.whenToUse !== "") out["whenToUse"] = memory.whenToUse;
  if (typeof memory.provider === "string" && memory.provider !== "") out["provider"] = memory.provider;
  if (typeof memory.path === "string" && memory.path !== "") out["path"] = memory.path;
  if (isSkillSource(memory.source)) out["source"] = memory.source;
  return out;
}
function isMissing2(error) {
  return typeof error === "object" && error !== null && error.code === "ENOENT";
}
function messageOf(error) {
  return error instanceof Error ? error.message : String(error);
}

// src/host/catalog.ts
var SOURCE_LABELS = {
  "workspace-dsh": { zh: "\u5F53\u524D\u5DE5\u4F5C\u533A .dsh/skills", en: "Workspace .dsh/skills" },
  "workspace-agents": { zh: "\u5F53\u524D\u5DE5\u4F5C\u533A .agents/skills", en: "Workspace .agents/skills" },
  custom: { zh: "\u81EA\u5B9A\u4E49\u76EE\u5F55", en: "Custom directories" },
  "global-dsh": { zh: "\u5168\u5C40 ~/.dsh/skills", en: "Global ~/.dsh/skills" },
  "global-agents": { zh: "\u5168\u5C40 ~/.agents/skills", en: "Global ~/.agents/skills" },
  builtin: { zh: "DSH \u5185\u7F6E", en: "DSH built-in" },
  extension: { zh: "\u62D3\u5C55", en: "Extensions" }
};
async function fileExists(target) {
  try {
    return (await stat3(target)).isFile();
  } catch {
    return false;
  }
}
function createCatalog(deps) {
  const workspaceRows = async (activeRoot) => {
    const seen = /* @__PURE__ */ new Set();
    const rows = [];
    for (const entry of deps.listWorkspaces()) {
      if (!entry.registered) continue;
      const root = path5.resolve(entry.root);
      const key = root.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      const exists = await stat3(root).then((info) => info.isDirectory()).catch(() => false);
      rows.push({
        root,
        name: entry.name !== "" ? entry.name : path5.basename(root) || root,
        active: key === activeRoot.toLowerCase(),
        missing: !exists
      });
    }
    if (!seen.has(activeRoot.toLowerCase()) && deps.isLive(activeRoot)) {
      const exists = await stat3(activeRoot).then((info) => info.isDirectory()).catch(() => false);
      rows.unshift({
        root: activeRoot,
        name: path5.basename(activeRoot) || activeRoot,
        active: true,
        missing: !exists
      });
    }
    rows.sort((a, b) => Number(b.active) - Number(a.active));
    return rows;
  };
  const build = async (workspaceRoot) => {
    const warnings = [];
    const scope = await canonicalWorkspaceRoot(workspaceRoot);
    const paused = deps.paused(scope);
    const projectRoot = await resolveProjectRoot(workspaceRoot);
    const roots = resolveRoots({
      dshHome: deps.dshHome,
      agentsHome: deps.agentsHome,
      customSkillDirs: deps.customSkillDirs(),
      workspaceRoot: projectRoot === "" ? workspaceRoot : projectRoot
    });
    const scanned = [];
    const rootBySource = /* @__PURE__ */ new Map();
    for (const spec of roots) {
      rootBySource.set(spec.source, spec.root);
      const result = await scanRoot(spec);
      scanned.push(...result.rows);
      warnings.push(...result.warnings);
    }
    const provided = await deps.providedRows(workspaceRoot);
    const merged = mergeRows({ scanned, provided: provided.rows });
    const grouped = /* @__PURE__ */ new Map();
    for (const row of merged) {
      const override = paused ? void 0 : deps.store.get(scope, row.name);
      const decorated = decorateRow(row, resolveEnablement({ row, override }));
      const bucket = grouped.get(row.source);
      if (bucket === void 0) grouped.set(row.source, [decorated]);
      else bucket.push(decorated);
    }
    const present = /* @__PURE__ */ new Set();
    for (const bucket of grouped.values()) for (const skill of bucket) present.add(skill.name);
    for (const record of paused ? [] : deps.store.recordsFor(scope)) {
      if (present.has(record.name)) continue;
      const skillPath = typeof record.path === "string" ? record.path : null;
      const orphaned = skillPath !== null && !await fileExists(skillPath);
      const source = isSkillSource(record.source) ? record.source : "builtin";
      const rebuilt = {
        name: record.name,
        description: typeof record.description === "string" && record.description !== "" ? record.description : `Skill ${record.name}`,
        whenToUse: typeof record.whenToUse === "string" ? record.whenToUse : null,
        path: skillPath,
        dir: skillPath === null ? null : path5.dirname(skillPath),
        source,
        category: SOURCE_CATEGORY[source] ?? "builtin",
        rank: SOURCE_RANK[source] ?? 600,
        provider: typeof record.provider === "string" && record.provider !== "" ? record.provider : "unknown",
        hasFile: skillPath !== null,
        linked: false,
        modelInvocable: false,
        userInvocable: false,
        workspaceRoot: null,
        workspaceName: null,
        shadowedBy: null,
        root: null,
        globalModelInvocable: false,
        globalUserInvocable: false,
        override: record.value,
        effectiveEnabled: false,
        userOnly: false,
        fileWritable: false,
        // Enabling here needs a readable body the shadow provider can serve.
        overrideWritable: skillPath !== null,
        reason: skillPath === null ? "providerBacked" : orphaned ? "noFile" : null,
        orphaned
      };
      present.add(record.name);
      const bucket = grouped.get(source);
      if (bucket === void 0) grouped.set(source, [rebuilt]);
      else bucket.push(rebuilt);
    }
    const groups = [];
    for (const [source, skills] of grouped) {
      const rank = SOURCE_RANK[source] ?? 600;
      groups.push({
        source,
        category: skills[0]?.category ?? "global",
        rank,
        root: rootBySource.get(source) ?? null,
        label: SOURCE_LABELS[source] ?? { zh: source, en: source },
        skills: [...skills].sort((a, b) => a.name.localeCompare(b.name))
      });
    }
    groups.sort((a, b) => a.rank - b.rank || a.source.localeCompare(b.source));
    let total = 0;
    let enabled = 0;
    for (const group of groups) {
      for (const skill of group.skills) {
        total += 1;
        if (skill.effectiveEnabled) enabled += 1;
      }
    }
    return {
      complete: provided.complete,
      workspace: workspaceRoot,
      workspaces: await workspaceRows(workspaceRoot),
      stats: { total, enabled, disabled: total - enabled },
      groups,
      warnings,
      restorable: deps.restorable(scope)
    };
  };
  const find = async (workspaceRoot, name2, skillPath) => {
    const payload = await build(workspaceRoot);
    for (const group of payload.groups) {
      for (const skill of group.skills) {
        if (skill.name !== name2) continue;
        if (skillPath !== void 0 && skill.path !== skillPath) continue;
        return skill;
      }
    }
    return void 0;
  };
  return { build, find, workspaces: workspaceRows };
}

// src/host/enablement/provider.ts
import path6 from "node:path";
var DISABLED_DESCRIPTION = "Disabled for this workspace by the skill manager.";
function isOverrideLocator(value) {
  return typeof value === "object" && value !== null && value.kind === "override";
}
function invocationOff() {
  return { modelInvocable: false, userInvocable: false };
}
function invocationOn() {
  return { modelInvocable: true, userInvocable: true };
}
function disabledCandidate(name2, workspaceRoot) {
  return {
    name: name2,
    description: DISABLED_DESCRIPTION,
    invocation: invocationOff(),
    source: "runtime",
    provider: OVERRIDE_PROVIDER_NAME,
    rank: OVERRIDE_RANK,
    locator: { kind: "override", name: name2, value: "disabled", filePath: null, workspaceRoot }
  };
}
function enabledCandidate(name2, body, workspaceRoot) {
  const candidate = {
    name: name2,
    description: body.description,
    invocation: invocationOn(),
    source: "runtime",
    provider: OVERRIDE_PROVIDER_NAME,
    rank: OVERRIDE_RANK,
    locator: { kind: "override", name: name2, value: "enabled", filePath: body.path, workspaceRoot },
    path: body.path,
    resourceBase: { kind: "directory", path: path6.dirname(body.path) }
  };
  if (typeof body.whenToUse === "string" && body.whenToUse !== "") {
    return { ...candidate, whenToUse: body.whenToUse };
  }
  return candidate;
}
function registerOverrideProvider(ctx, options) {
  const { store, readSkill, homes: readHomes, paused, ready, warn } = options;
  let control = null;
  const loadBody = async (name2, remembered, workspaceRoot, globalRoots) => {
    if (remembered !== null) {
      const body = await readSkill(name2, remembered);
      if (body !== void 0) return body;
    }
    const located = await findInstructionFile(workspaceRoot, name2, globalRoots);
    if (located === null || located === remembered) return null;
    return await readSkill(name2, located) ?? null;
  };
  const provider = {
    name: OVERRIDE_PROVIDER_NAME,
    async list(lookup) {
      const cwd = lookup.cwd;
      if (typeof cwd !== "string" || cwd === "") return [];
      try {
        await ready;
      } catch {
      }
      const root = await canonicalWorkspaceRoot(cwd);
      if (paused(root)) return [];
      const records = store.recordsFor(root);
      if (records.length === 0) return [];
      const globalRoots = readHomes();
      const candidates = [];
      for (const record of records) {
        if (record.value === "disabled") {
          candidates.push(disabledCandidate(record.name, root));
          continue;
        }
        const body = await loadBody(record.name, record.path ?? null, root, globalRoots);
        if (body === null) {
          warn(`skill-manager-overrides: cannot enable "${record.name}": no readable instruction file`);
          continue;
        }
        candidates.push(enabledCandidate(record.name, body, root));
      }
      return candidates;
    },
    async get(candidate) {
      const locator = candidate.locator;
      if (!isOverrideLocator(locator)) return void 0;
      if (locator.value === "disabled" || locator.filePath === null) return void 0;
      const body = await readSkill(locator.name, locator.filePath);
      if (body === void 0) return void 0;
      return {
        name: locator.name,
        description: body.description,
        content: body.content,
        invocation: invocationOn(),
        source: "runtime",
        provider: OVERRIDE_PROVIDER_NAME,
        path: locator.filePath,
        resourceBase: { kind: "directory", path: path6.dirname(locator.filePath) }
      };
    }
  };
  const dispose = ctx.skills.registerProvider((registrationControl) => {
    control = registrationControl;
    return provider;
  });
  return {
    dispose,
    invalidate: () => {
      try {
        control?.invalidate();
      } catch (error) {
        warn(`skill-manager-overrides: invalidate failed: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
  };
}
async function findInstructionFile(workspaceRoot, name2, homes) {
  const { stat: stat9 } = await import("node:fs/promises");
  const roots = [
    path6.join(workspaceRoot, ".dsh", "skills"),
    path6.join(workspaceRoot, ".agents", "skills"),
    ...homes
  ];
  for (const root of roots) {
    for (const candidate of [path6.join(root, name2, "SKILL.md"), path6.join(root, `${name2}.md`)]) {
      const info = await stat9(candidate).catch(() => void 0);
      if (info?.isFile() === true) return candidate;
    }
  }
  return null;
}

// src/host/cordis.ts
function getLoader(context) {
  try {
    const loader = context.get("loader", false);
    if (typeof loader === "object" && loader !== null && typeof loader.entries === "function") {
      return loader;
    }
  } catch {
  }
  return void 0;
}

// src/host/cleanup.ts
import { stat as stat4 } from "node:fs/promises";
var DAY_MS = 24 * 60 * 60 * 1e3;
async function isDirectory2(target) {
  try {
    return (await stat4(target)).isDirectory();
  } catch {
    return false;
  }
}
async function isFile(target) {
  try {
    return (await stat4(target)).isFile();
  } catch {
    return false;
  }
}
function createCleanup(deps) {
  const byRoot = () => {
    const groups = /* @__PURE__ */ new Map();
    for (const record of deps.store.all()) {
      const key = normalizeWorkspaceRoot(record.workspaceRoot);
      const group = groups.get(key);
      if (group === void 0) groups.set(key, { root: record.workspaceRoot, records: 1 });
      else groups.set(key, { root: group.root, records: group.records + 1 });
    }
    return groups;
  };
  const collect = async () => {
    const groups = byRoot();
    const missing = /* @__PURE__ */ new Set();
    const missingRoots = [];
    for (const [key, group] of groups) {
      if (await isDirectory2(group.root)) continue;
      missing.add(key);
      missingRoots.push(group);
    }
    const staleSkills = [];
    for (const record of deps.store.all()) {
      if (missing.has(normalizeWorkspaceRoot(record.workspaceRoot))) continue;
      if (typeof record.path !== "string" || record.path === "") continue;
      if (await isFile(record.path)) continue;
      staleSkills.push({ root: record.workspaceRoot, name: record.name, path: record.path });
    }
    const { retention } = deps.settings.get();
    const now = deps.now();
    const retired = [];
    for (const root of deps.store.roots()) {
      if (root.retiredAt === void 0) continue;
      const days = retention.enabled ? Math.max(1, retention.days) : 0;
      const remainingDays = Math.max(0, Math.ceil((root.retiredAt + days * DAY_MS - now) / DAY_MS));
      const held = deps.store.recordsFor(root.root);
      retired.push({
        root: root.root,
        title: root.title ?? null,
        remainingDays,
        records: held.length,
        names: held.map((record) => record.name)
      });
    }
    return { missingRoots, staleSkills, retired };
  };
  return {
    async report() {
      const found = await collect();
      return { ...found, collapsed: deps.store.collapsed };
    },
    async remove(kind) {
      const found = await collect();
      let removed = 0;
      if (kind === "missing-roots") {
        for (const entry of found.missingRoots) {
          await deps.store.deleteRoot(entry.root);
          removed += entry.records;
        }
      } else {
        for (const entry of found.staleSkills) {
          await deps.store.set(entry.root, entry.name, "default");
          removed += 1;
        }
      }
      return { removed };
    }
  };
}

// src/host/lifecycle.ts
var DAY_MS2 = 24 * 60 * 60 * 1e3;
function messageOf2(error) {
  return error instanceof Error ? error.message : String(error);
}
function createLifecycle(deps) {
  let registrySnapshot = /* @__PURE__ */ new Map();
  const readRegistry = async () => {
    const map = /* @__PURE__ */ new Map();
    for (const entry of deps.registry()) {
      if (typeof entry.root !== "string" || entry.root === "") continue;
      const key = await canonicalWorkspaceRoot(entry.root);
      if (!map.has(key)) map.set(key, entry);
    }
    return map;
  };
  const liveDirectories = async () => {
    const set = /* @__PURE__ */ new Set();
    for (const cwd of deps.sessionCwds()) {
      if (typeof cwd !== "string" || cwd === "") continue;
      set.add(await canonicalWorkspaceRoot(cwd));
    }
    return set;
  };
  const retainMs = () => {
    const { retention } = deps.settings.get();
    return retention.enabled ? Math.max(1, retention.days) * DAY_MS2 : 0;
  };
  const reconcile = async () => {
    const registry = await readRegistry();
    const sessions = await liveDirectories();
    registrySnapshot = registry;
    const now = deps.now();
    const retaining = retainMs();
    const known = /* @__PURE__ */ new Map();
    for (const record of deps.store.roots()) known.set(await canonicalWorkspaceRoot(record.root), record);
    for (const record of deps.store.all()) {
      const key = await canonicalWorkspaceRoot(record.workspaceRoot);
      if (!known.has(key)) known.set(key, { root: record.workspaceRoot });
    }
    for (const record of known.values()) {
      const key = normalizeWorkspaceRoot(record.root);
      const live = registry.get(key);
      if (live !== void 0) {
        const patch = {};
        if (record.registeredAt === void 0) patch.registeredAt = now;
        if (live.title !== void 0 && live.title !== record.title) patch.title = live.title;
        if (live.id !== void 0 && live.id !== record.workspaceId) {
          if (record.workspaceId !== void 0) {
            patch.retiredAt = record.retiredAt ?? now;
            patch.promptedAt = null;
          }
          patch.workspaceId = live.id;
        }
        if (Object.keys(patch).length > 0) await deps.store.updateRoot(record.root, patch);
        continue;
      }
      if (record.registeredAt === void 0) continue;
      if (retaining === 0) {
        if (!sessions.has(key)) await deps.store.deleteRoot(record.root);
        continue;
      }
      if (record.retiredAt === void 0) {
        await deps.store.updateRoot(record.root, { retiredAt: now, promptedAt: null });
        continue;
      }
      if (now - record.retiredAt < retaining) continue;
      if (sessions.has(key)) continue;
      await deps.store.deleteRoot(record.root);
    }
  };
  return {
    async run() {
      try {
        await reconcile();
      } catch (error) {
        deps.warn(`skill-manager: lifecycle reconciliation failed: ${messageOf2(error)}`);
      }
    },
    isPaused(workspaceRoot) {
      const record = deps.store.rootOf(workspaceRoot);
      if (record === void 0 || record.retiredAt === void 0) return false;
      return registrySnapshot.has(normalizeWorkspaceRoot(workspaceRoot));
    },
    restorable(workspaceRoot) {
      const record = deps.store.rootOf(workspaceRoot);
      if (record === void 0 || record.retiredAt === void 0) return null;
      if (!registrySnapshot.has(normalizeWorkspaceRoot(workspaceRoot))) return null;
      const { retention } = deps.settings.get();
      if (!retention.enabled) return null;
      const expiresAt = record.retiredAt + Math.max(1, retention.days) * DAY_MS2;
      const remainingDays = Math.max(0, Math.ceil((expiresAt - deps.now()) / DAY_MS2));
      return {
        root: record.root,
        title: record.title ?? null,
        retiredAt: record.retiredAt,
        expiresAt,
        remainingDays,
        prompted: record.promptedAt !== void 0
      };
    },
    async decide(workspaceRoot, restore) {
      const canonical = await canonicalWorkspaceRoot(workspaceRoot);
      const record = deps.store.rootOf(canonical);
      if (record === void 0) return;
      const now = deps.now();
      if (restore) {
        await deps.store.updateRoot(canonical, { retiredAt: null, promptedAt: null, registeredAt: now });
        return;
      }
      await deps.store.deleteRoot(canonical);
    }
  };
}

// src/host/routes/index.ts
import { existsSync } from "node:fs";
import { mkdir as mkdir3, readFile as readFile4, readdir as readdir4, rename as rename2, rm as rm2, stat as stat7, writeFile as writeFile2 } from "node:fs/promises";
import path9 from "node:path";

// src/shared/settings.ts
var WORKSPACE_RULES = ["registry-first", "latest-session"];
var INSTALL_HOMES = ["dsh", "agents"];
var INSTALL_MODES = ["copy", "link"];
var PREVIEW_LAYERINGS = ["squeeze", "overlay"];
var SETTINGS_VERSION = 2;
var RETENTION_DAYS_MIN = 1;
var RETENTION_DAYS_MAX = 365;
var RETENTION_PRESETS = [7, 30, 60];
var DEFAULT_RETENTION_DAYS = RETENTION_PRESETS[0] ?? 7;
var DEFAULT_SETTINGS = {
  workspaceRule: "registry-first",
  notices: { workspaceDisable: true },
  retention: { enabled: true, days: DEFAULT_RETENTION_DAYS },
  // A global install is a copy into `~/.dsh/skills`; a workspace install is a
  // link into `<workspace>/.agents/skills`.
  install: {
    global: { home: "dsh", mode: "copy" },
    workspace: { home: "agents", mode: "link" }
  },
  // Squeezing is the default because it keeps the list fully usable beside the
  // preview; an overlay is the deliberate choice for someone who wants the list
  // untouched and reads the preview as a temporary look.
  preview: { layering: "squeeze" }
};
function isWorkspaceRule(value) {
  return typeof value === "string" && WORKSPACE_RULES.includes(value);
}
function isInstallHome(value) {
  return typeof value === "string" && INSTALL_HOMES.includes(value);
}
function isInstallMode(value) {
  return typeof value === "string" && INSTALL_MODES.includes(value);
}
function isPreviewLayering(value) {
  return typeof value === "string" && PREVIEW_LAYERINGS.includes(value);
}
function recordOf(value) {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return {};
  return value;
}
function daysOf(value) {
  if (typeof value !== "number" || !Number.isInteger(value)) return void 0;
  if (value < RETENTION_DAYS_MIN || value > RETENTION_DAYS_MAX) return void 0;
  return value;
}
function installDefaultOf(raw, fallback) {
  const source = recordOf(raw);
  return {
    home: isInstallHome(source["home"]) ? source["home"] : fallback.home,
    mode: isInstallMode(source["mode"]) ? source["mode"] : fallback.mode
  };
}
function sanitizeSettings(raw) {
  const source = recordOf(raw);
  const notices = recordOf(source["notices"]);
  const retention = recordOf(source["retention"]);
  const install = recordOf(source["install"]);
  const preview = recordOf(source["preview"]);
  const days = daysOf(retention["days"]);
  return {
    workspaceRule: isWorkspaceRule(source["workspaceRule"]) ? source["workspaceRule"] : DEFAULT_SETTINGS.workspaceRule,
    notices: {
      workspaceDisable: typeof notices["workspaceDisable"] === "boolean" ? notices["workspaceDisable"] : DEFAULT_SETTINGS.notices.workspaceDisable
    },
    retention: {
      enabled: typeof retention["enabled"] === "boolean" ? retention["enabled"] : DEFAULT_SETTINGS.retention.enabled,
      days: days ?? DEFAULT_SETTINGS.retention.days
    },
    install: {
      global: installDefaultOf(install["global"], DEFAULT_SETTINGS.install.global),
      workspace: installDefaultOf(install["workspace"], DEFAULT_SETTINGS.install.workspace)
    },
    preview: {
      layering: isPreviewLayering(preview["layering"]) ? preview["layering"] : DEFAULT_SETTINGS.preview.layering
    }
  };
}
function mergeSettings(base, patch) {
  return {
    workspaceRule: patch.workspaceRule ?? base.workspaceRule,
    notices: { ...base.notices, ...patch.notices },
    retention: { ...base.retention, ...patch.retention },
    install: {
      global: { ...base.install.global, ...patch.install?.global },
      workspace: { ...base.install.workspace, ...patch.install?.workspace }
    },
    preview: { ...base.preview, ...patch.preview }
  };
}
function installDefaultFor(settings, target) {
  return settings.install[target];
}
function parseSettingsPatch(raw) {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return { ok: false, error: "expected a settings object" };
  }
  const source = raw;
  const patch = {};
  if (source["workspaceRule"] !== void 0) {
    if (!isWorkspaceRule(source["workspaceRule"])) {
      return { ok: false, error: `workspaceRule must be one of ${WORKSPACE_RULES.join(", ")}` };
    }
    patch.workspaceRule = source["workspaceRule"];
  }
  if (source["notices"] !== void 0) {
    const notices = recordOf(source["notices"]);
    if (notices["workspaceDisable"] !== void 0) {
      if (typeof notices["workspaceDisable"] !== "boolean") {
        return { ok: false, error: "notices.workspaceDisable must be a boolean" };
      }
      patch.notices = { workspaceDisable: notices["workspaceDisable"] };
    }
  }
  if (source["retention"] !== void 0) {
    const retention = recordOf(source["retention"]);
    if (retention["enabled"] !== void 0) {
      if (typeof retention["enabled"] !== "boolean") {
        return { ok: false, error: "retention.enabled must be a boolean" };
      }
      patch.retention = { enabled: retention["enabled"] };
    }
    if (retention["days"] !== void 0) {
      const days = daysOf(retention["days"]);
      if (days === void 0) {
        return {
          ok: false,
          error: `retention.days must be a whole number between ${RETENTION_DAYS_MIN} and ${RETENTION_DAYS_MAX}`
        };
      }
      patch.retention = { ...patch.retention ?? {}, days };
    }
  }
  if (source["install"] !== void 0) {
    if (typeof source["install"] !== "object" || source["install"] === null || Array.isArray(source["install"])) {
      return { ok: false, error: "install must be an object" };
    }
    const install = recordOf(source["install"]);
    const parsed = {};
    for (const target of ["global", "workspace"]) {
      if (install[target] === void 0) continue;
      const entry = recordOf(install[target]);
      const next = {};
      if (entry["home"] !== void 0) {
        if (!isInstallHome(entry["home"])) {
          return { ok: false, error: `install.${target}.home must be one of ${INSTALL_HOMES.join(", ")}` };
        }
        next.home = entry["home"];
      }
      if (entry["mode"] !== void 0) {
        if (!isInstallMode(entry["mode"])) {
          return { ok: false, error: `install.${target}.mode must be one of ${INSTALL_MODES.join(", ")}` };
        }
        next.mode = entry["mode"];
      }
      if (next.home !== void 0 || next.mode !== void 0) parsed[target] = next;
    }
    if (parsed.global !== void 0 || parsed.workspace !== void 0) patch.install = parsed;
  }
  if (source["preview"] !== void 0) {
    const preview = recordOf(source["preview"]);
    if (preview["layering"] !== void 0) {
      if (!isPreviewLayering(preview["layering"])) {
        return { ok: false, error: `preview.layering must be one of ${PREVIEW_LAYERINGS.join(", ")}` };
      }
      patch.preview = { layering: preview["layering"] };
    }
  }
  return { ok: true, patch };
}

// src/host/install/sources.ts
import { readdir as readdir2, readFile as readFile3, stat as stat5 } from "node:fs/promises";
import path7 from "node:path";

// src/host/archive/zip.ts
import { inflateRawSync } from "node:zlib";
var EOCD_SIGNATURE = 101010256;
var CENTRAL_SIGNATURE = 33639248;
var LOCAL_SIGNATURE = 67324752;
var ZIP64_LOCATOR_SIGNATURE = 117853008;
function findEndOfCentralDirectory(buffer) {
  const minimum = 22;
  if (buffer.length < minimum) throw new Error("zip: archive is too small to be valid");
  const lowerBound = Math.max(0, buffer.length - minimum - 65535);
  for (let offset = buffer.length - minimum; offset >= lowerBound; offset -= 1) {
    if (buffer.readUInt32LE(offset) === EOCD_SIGNATURE) return offset;
  }
  throw new Error("zip: end-of-central-directory record not found");
}
function readZip(buffer, limits = {}) {
  const effective = {
    maxEntries: limits.maxEntries ?? ZIP_LIMITS.maxEntries,
    maxTotalBytes: limits.maxTotalBytes ?? ZIP_LIMITS.maxTotalBytes,
    maxEntryBytes: limits.maxEntryBytes ?? ZIP_LIMITS.maxEntryBytes
  };
  const eocd = findEndOfCentralDirectory(buffer);
  if (eocd >= 20 && buffer.readUInt32LE(eocd - 20) === ZIP64_LOCATOR_SIGNATURE) {
    throw new Error("zip: zip64 archives are not supported");
  }
  const entryCount = buffer.readUInt16LE(eocd + 10);
  if (entryCount > effective.maxEntries) {
    throw new Error(`zip: ${entryCount} entries exceeds the ${effective.maxEntries} entry limit`);
  }
  const centralSize = buffer.readUInt32LE(eocd + 12);
  const centralOffset = buffer.readUInt32LE(eocd + 16);
  if (centralOffset + centralSize > buffer.length) {
    throw new Error("zip: central directory lies outside the archive");
  }
  const entries = [];
  let total = 0;
  let cursor = centralOffset;
  for (let index = 0; index < entryCount; index += 1) {
    if (cursor + 46 > buffer.length) throw new Error("zip: truncated central directory entry");
    if (buffer.readUInt32LE(cursor) !== CENTRAL_SIGNATURE) {
      throw new Error(`zip: bad central directory signature at entry ${index}`);
    }
    const flags = buffer.readUInt16LE(cursor + 8);
    const method = buffer.readUInt16LE(cursor + 10);
    const compressedSize = buffer.readUInt32LE(cursor + 20);
    const uncompressedSize = buffer.readUInt32LE(cursor + 24);
    const nameLength = buffer.readUInt16LE(cursor + 28);
    const extraLength = buffer.readUInt16LE(cursor + 30);
    const commentLength = buffer.readUInt16LE(cursor + 32);
    const localOffset = buffer.readUInt32LE(cursor + 42);
    const nameStart = cursor + 46;
    if (nameStart + nameLength > buffer.length) throw new Error("zip: truncated entry name");
    const rawName = buffer.toString("utf8", nameStart, nameStart + nameLength);
    const next = nameStart + nameLength + extraLength + commentLength;
    const name2 = validateEntryName(rawName);
    if (!name2.endsWith("/")) {
      if ((flags & 1) !== 0) throw new Error(`zip: entry "${name2}" is encrypted`);
      if (uncompressedSize > effective.maxEntryBytes) {
        throw new Error(`zip: entry "${name2}" exceeds the ${effective.maxEntryBytes} byte limit`);
      }
      total += uncompressedSize;
      if (total > effective.maxTotalBytes) {
        throw new Error(`zip: expanded size exceeds the ${effective.maxTotalBytes} byte limit`);
      }
      const data = inflateEntry(buffer, localOffset, method, compressedSize, uncompressedSize, name2);
      entries.push({ path: name2, data });
    }
    cursor = next;
  }
  if (entries.length === 0) throw new Error("zip: archive contains no files");
  return entries;
}
function validateEntryName(rawName) {
  const name2 = rawName.replace(/\\/g, "/");
  if (name2.startsWith("/") || /^[A-Za-z]:/.test(name2)) {
    throw new Error(`zip: entry "${rawName}" uses an absolute path`);
  }
  const segments = name2.split("/");
  if (segments.some((segment) => segment === "..")) {
    throw new Error(`zip: entry "${rawName}" escapes the archive root`);
  }
  return segments.filter((segment) => segment !== "" && segment !== ".").join("/");
}
function inflateEntry(buffer, localOffset, method, compressedSize, uncompressedSize, name2) {
  if (localOffset + 30 > buffer.length) throw new Error(`zip: entry "${name2}" has a bad local header`);
  if (buffer.readUInt32LE(localOffset) !== LOCAL_SIGNATURE) {
    throw new Error(`zip: entry "${name2}" has a bad local header signature`);
  }
  const localNameLength = buffer.readUInt16LE(localOffset + 26);
  const localExtraLength = buffer.readUInt16LE(localOffset + 28);
  const dataStart = localOffset + 30 + localNameLength + localExtraLength;
  const dataEnd = dataStart + compressedSize;
  if (dataEnd > buffer.length) throw new Error(`zip: entry "${name2}" is truncated`);
  const payload = buffer.subarray(dataStart, dataEnd);
  if (method === 0) return Buffer.from(payload);
  if (method === 8) {
    const inflated = inflateRawSync(payload);
    if (inflated.length !== uncompressedSize) {
      throw new Error(`zip: entry "${name2}" inflated to an unexpected size`);
    }
    return inflated;
  }
  throw new Error(`zip: entry "${name2}" uses unsupported compression method ${method}`);
}

// src/host/install/sources.ts
var SKILL_FILE2 = "SKILL.md";
function isSkippedDir(name2) {
  if (name2.startsWith(".")) return true;
  return DETECT_SKIP_DIRS.includes(name2);
}
function within(parent, child) {
  if (parent === "") return true;
  return child === parent || child.startsWith(`${parent}/`);
}
function joinPosix(prefix, name2) {
  return prefix === "" ? name2 : `${prefix}/${name2}`;
}
function parentOf(filePath) {
  const index = filePath.lastIndexOf("/");
  return index === -1 ? "" : filePath.slice(0, index);
}
function toSkillName(raw) {
  return raw.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}
function messageOf3(error) {
  return error instanceof Error ? error.message : String(error);
}
async function readTreeFile(file) {
  if (file.data !== null) return file.data;
  if (file.absolute === null) throw new Error(`install: no readable source for ${file.path}`);
  return readFile3(file.absolute);
}
async function walkFolder(folderPath) {
  const files = [];
  const visited = /* @__PURE__ */ new Set();
  let total = 0;
  const walk = async (absolute, prefix, depth) => {
    const resolved = path7.resolve(absolute).toLowerCase();
    if (visited.has(resolved)) return;
    visited.add(resolved);
    const entries = await readdir2(absolute, { withFileTypes: true }).catch(() => void 0);
    if (entries === void 0) return;
    for (const entry of entries) {
      const childAbsolute = path7.join(absolute, entry.name);
      const childPrefix = joinPosix(prefix, entry.name);
      const descend = async () => {
        if (depth >= DETECT_MAX_DEPTH) return;
        if (isSkippedDir(entry.name)) return;
        await walk(childAbsolute, childPrefix, depth + 1);
      };
      if (entry.isDirectory()) {
        await descend();
        continue;
      }
      if (entry.isSymbolicLink()) {
        const info2 = await stat5(childAbsolute).catch(() => void 0);
        if (info2?.isDirectory() === true) {
          await descend();
          continue;
        }
        if (info2?.isFile() !== true) continue;
      } else if (!entry.isFile()) {
        continue;
      }
      const info = await stat5(childAbsolute).catch(() => void 0);
      if (info === void 0 || !info.isFile()) continue;
      total += info.size;
      if (files.length >= FOLDER_INSTALL_LIMITS.maxFiles) {
        throw new Error(`install: folder has more than ${FOLDER_INSTALL_LIMITS.maxFiles} files`);
      }
      if (total > FOLDER_INSTALL_LIMITS.maxBytes) {
        throw new Error(`install: folder exceeds the ${FOLDER_INSTALL_LIMITS.maxBytes} byte limit`);
      }
      files.push({ path: childPrefix, size: info.size, data: null, absolute: childAbsolute });
    }
  };
  await walk(path7.resolve(folderPath), "", 0);
  return files;
}
function bundleRoots(files) {
  const roots = /* @__PURE__ */ new Set();
  for (const file of files) {
    if (path7.posix.basename(file.path) !== SKILL_FILE2) continue;
    roots.add(parentOf(file.path));
  }
  return [...roots].sort((a, b) => {
    const depth = a.split("/").length - b.split("/").length;
    return depth !== 0 ? depth : a.localeCompare(b);
  });
}
function filesOfRoot(files, root, roots) {
  const nested = roots.filter((entry) => entry !== root && within(root, entry));
  return files.filter((file) => {
    if (!within(root, file.path)) return false;
    for (const entry of nested) {
      if (file.path.startsWith(`${entry}/`)) return false;
    }
    return true;
  });
}
async function describeRoot(root, owned, fallbackName) {
  const warnings = [];
  const folder = root === "" ? fallbackName : path7.posix.basename(root);
  const directory = toSkillName(folder);
  const instruction = owned.find((file) => file.path === joinPosix(root, SKILL_FILE2));
  let declared = null;
  let description = "";
  if (instruction !== void 0) {
    try {
      const parsed = parseFrontmatter((await readTreeFile(instruction)).toString("utf8"));
      const rawName = parsed.data["name"];
      if (typeof rawName === "string") {
        const normalized = toSkillName(rawName);
        if (normalized !== "" && normalized !== directory) declared = normalized;
      }
      const rawDescription = parsed.data["description"];
      if (typeof rawDescription === "string") description = rawDescription.replace(/\s+/g, " ").trim();
    } catch (error) {
      warnings.push(`install: cannot read ${joinPosix(root, SKILL_FILE2)}: ${messageOf3(error)}`);
    }
  }
  const name2 = isSkillName(directory) ? directory : declared ?? toSkillName(fallbackName);
  if (!isSkillName(name2)) {
    warnings.push(`install: "${root === "" ? "." : root}" does not yield a kebab-case skill name`);
  }
  return {
    skill: { name: name2, description, dir: root, files: owned.length, declaredName: declared },
    warnings
  };
}
function sourceOf(root, filesPromise, fallbackName) {
  return {
    root,
    async scan() {
      const files = await filesPromise();
      const roots = bundleRoots(files);
      if (roots.length === 0) return { skills: [], warnings: [], source: root };
      const skills = [];
      const warnings = [];
      const seen = /* @__PURE__ */ new Map();
      for (const candidate of roots) {
        const described = await describeRoot(candidate, filesOfRoot(files, candidate, roots), fallbackName);
        warnings.push(...described.warnings);
        const where = candidate === "" ? "." : candidate;
        const duplicate = seen.get(described.skill.name);
        if (duplicate !== void 0) {
          warnings.push(
            `install: ${described.skill.name} appears twice (${duplicate} and ${where}); only the first is installed`
          );
          continue;
        }
        seen.set(described.skill.name, where);
        skills.push(described.skill);
      }
      return { skills, warnings, source: root };
    },
    async prepare(sourcePath) {
      const files = await filesPromise();
      const roots = bundleRoots(files);
      const wanted = sourcePath === "." ? "" : sourcePath;
      if (wanted !== "" && !roots.includes(wanted)) {
        throw new Error(`install: no skill bundle at ${sourcePath === "" ? "." : sourcePath} under ${root}`);
      }
      const owned = filesOfRoot(files, wanted, roots);
      if (!owned.some((file) => file.path === joinPosix(wanted, SKILL_FILE2))) {
        throw new Error(`install: ${sourcePath === "" ? "." : sourcePath} has no SKILL.md`);
      }
      const prepared = await Promise.all(
        owned.map(async (file) => ({
          relativePath: wanted === "" ? file.path : file.path.slice(wanted.length + 1),
          data: await readTreeFile(file)
        }))
      );
      return {
        files: prepared,
        source: wanted === "" ? root : path7.posix.join(root, wanted),
        warnings: []
      };
    }
  };
}
async function openFolderSource(folderPath, hintName) {
  const info = await stat5(folderPath).catch(() => void 0);
  if (info === void 0 || !info.isDirectory()) {
    throw new Error(`install: cannot read folder ${folderPath}`);
  }
  const root = path7.resolve(folderPath);
  let cached;
  const files = () => {
    cached ??= walkFolder(root);
    return cached;
  };
  return sourceOf(root, files, hintName ?? path7.basename(root));
}
function openZipSource(buffer, hintName) {
  let cached;
  const files = () => {
    cached ??= Promise.resolve(
      readZip(buffer, ZIP_LIMITS).map((entry) => ({
        path: entry.path,
        size: entry.data.length,
        data: entry.data,
        absolute: null
      }))
    );
    return cached;
  };
  return sourceOf(hintName ?? "archive", files, hintName ?? "skill");
}
async function detectInFolder(folderPath, hintName) {
  const source = await openFolderSource(folderPath, hintName);
  const scan = await source.scan();
  if (scan.skills.length === 0) throw new Error(`install: ${folderPath} contains no SKILL.md`);
  return scan;
}
async function detectInZip(buffer, hintName) {
  const scan = await openZipSource(buffer, hintName).scan();
  if (scan.skills.length === 0) throw new Error("install: the archive contains no SKILL.md");
  return scan;
}
function parseGithubUrl(url) {
  let parsed;
  try {
    parsed = new URL(url.trim());
  } catch {
    throw new Error("install: that is not a valid URL");
  }
  const host = parsed.hostname.toLowerCase();
  const segments = parsed.pathname.split("/").filter((segment) => segment !== "");
  if (host === "raw.githubusercontent.com") {
    const [owner2, repo2, ref2, ...rest2] = segments;
    if (owner2 === void 0 || repo2 === void 0 || ref2 === void 0 || rest2.length === 0) {
      throw new Error("install: raw URL must look like raw.githubusercontent.com/owner/repo/ref/path");
    }
    const filePath2 = rest2.join("/");
    return { owner: owner2, repo: repo2, ref: ref2, skillDir: path7.posix.dirname(filePath2) };
  }
  if (host !== "github.com" && host !== "www.github.com") {
    throw new Error(`install: unsupported host "${host}": only github.com and raw.githubusercontent.com are accepted`);
  }
  const [owner, repo, kind, ref, ...rest] = segments;
  if (owner === void 0 || repo === void 0) throw new Error("install: URL must name an owner and a repository");
  if (kind !== "blob" && kind !== "tree") {
    throw new Error("install: URL must be a blob or tree link to SKILL.md");
  }
  if (ref === void 0 || rest.length === 0) throw new Error("install: URL must name a branch and a path");
  const filePath = rest.join("/");
  const skillDir = filePath.toLowerCase().endsWith("/skill.md") ? path7.posix.dirname(filePath) : filePath;
  return { owner, repo: repo.replace(/\.git$/i, ""), ref, skillDir };
}
var GITHUB_HEADERS = { "user-agent": "dsh-plugin-manager", accept: "application/vnd.github+json" };
async function detectInGithub(url) {
  if (url.trim() === "") throw new Error("install: no URL was provided");
  const location = parseGithubUrl(url);
  const bundle = await prepareFromGithub(url);
  const parsed = parseFrontmatter(bundle.files[0]?.data.toString("utf8") ?? "");
  const rawName = parsed.data["name"];
  const candidate = typeof rawName === "string" ? toSkillName(rawName) : "";
  const folder = path7.posix.basename(location.skillDir);
  const name2 = isSkillName(candidate) ? candidate : toSkillName(folder);
  const rawDescription = parsed.data["description"];
  const description = typeof rawDescription === "string" ? rawDescription.replace(/\s+/g, " ").trim() : "";
  return {
    source: `github:${location.owner}/${location.repo}/${location.skillDir}`,
    warnings: bundle.warnings,
    skills: [
      {
        name: name2,
        description,
        dir: "",
        files: bundle.files.length,
        declaredName: candidate !== "" && candidate !== name2 ? candidate : null
      }
    ]
  };
}
async function prepareFromGithub(url) {
  const location = parseGithubUrl(url);
  const warnings = [];
  const rawBase = `https://raw.githubusercontent.com/${location.owner}/${location.repo}/${location.ref}`;
  const skillResponse = await fetch(`${rawBase}/${location.skillDir}/SKILL.md`, { headers: GITHUB_HEADERS });
  if (!skillResponse.ok) {
    throw new Error(`install: cannot fetch SKILL.md (HTTP ${skillResponse.status})`);
  }
  const skillText = Buffer.from(await skillResponse.text(), "utf8");
  const files = [{ relativePath: SKILL_FILE2, data: skillText }];
  try {
    const listingUrl = `https://api.github.com/repos/${location.owner}/${location.repo}/contents/${location.skillDir}?ref=${encodeURIComponent(location.ref)}`;
    const listingResponse = await fetch(listingUrl, { headers: GITHUB_HEADERS });
    if (!listingResponse.ok) {
      warnings.push(`install: could not list sibling files (HTTP ${listingResponse.status}); installed SKILL.md only`);
    } else {
      const listing = await listingResponse.json();
      if (Array.isArray(listing)) {
        for (const entry of listing) {
          if (entry["type"] !== "file") continue;
          const name2 = entry["name"];
          if (typeof name2 !== "string" || name2 === SKILL_FILE2) continue;
          const downloadUrl = entry["download_url"];
          if (typeof downloadUrl !== "string") continue;
          const fileResponse = await fetch(downloadUrl, { headers: { "user-agent": GITHUB_HEADERS["user-agent"] } });
          if (!fileResponse.ok) {
            warnings.push(`install: skipped ${name2} (HTTP ${fileResponse.status})`);
            continue;
          }
          files.push({ relativePath: name2, data: Buffer.from(await fileResponse.arrayBuffer()) });
        }
      }
    }
  } catch (error) {
    warnings.push(`install: could not list sibling files (${messageOf3(error)})`);
  }
  return { files, source: `github:${location.owner}/${location.repo}/${location.skillDir}`, warnings };
}

// src/host/install/writer.ts
import { lstat as lstat3, mkdir as mkdir2, readdir as readdir3, rm, stat as stat6, symlink, writeFile } from "node:fs/promises";
import path8 from "node:path";
function destinationRoot(request) {
  const home = request.home ?? "dsh";
  if (request.target === "global") {
    const base = home === "agents" ? request.agentsHome : request.dshHome;
    return path8.join(base, "skills");
  }
  if (request.workspaceRoot === null || request.workspaceRoot === "") {
    throw new Error("install: a workspace install needs a workspace");
  }
  return path8.join(request.workspaceRoot, home === "agents" ? ".agents" : ".dsh", "skills");
}
function normalizeSkillFile(files, name2) {
  const index = files.findIndex((file) => file.relativePath === "SKILL.md");
  if (index === -1) throw new Error("install: bundle has no SKILL.md");
  const original = files[index].data.toString("utf8");
  const parsed = parseFrontmatter(original);
  const declared = typeof parsed.data["name"] === "string" ? parsed.data["name"].trim() : "";
  const description = typeof parsed.data["description"] === "string" ? parsed.data["description"].trim() : "";
  let note = null;
  if (declared !== name2) note = `install: rewrote frontmatter name "${declared}" to "${name2}"`;
  const data = { ...parsed.data, name: name2 };
  if (description === "") data["description"] = `Skill ${name2}`;
  const rewritten = serializeFrontmatter({ data, body: parsed.body, hasFrontmatter: true });
  const next = [...files];
  next[index] = { relativePath: "SKILL.md", data: Buffer.from(rewritten, "utf8") };
  return { files: next, note };
}
async function isEmptyElsewhere(directory) {
  const entries = await readdir3(directory).catch(() => void 0);
  if (entries === void 0) return true;
  return entries.every((entry) => entry.startsWith("."));
}
async function resolveDestination(request) {
  const root = destinationRoot(request);
  const directory = path8.join(root, request.name);
  const wanted = request.mode ?? "copy";
  const linkSource = request.linkSource ?? null;
  const warnings = [];
  if (wanted !== "link") return { root, directory, linked: false, warnings };
  if (linkSource === null || linkSource === "") {
    warnings.push("install: this source has no lasting folder to link to, so it was copied instead");
    return { root, directory, linked: false, warnings };
  }
  const source = path8.resolve(linkSource);
  if (source === path8.resolve(directory)) {
    warnings.push("install: the source is already the destination, so it was left as it is");
    return { root, directory, linked: false, warnings };
  }
  const info = await stat6(source).catch(() => void 0);
  if (info === void 0 || !info.isDirectory()) {
    warnings.push("install: the source folder is gone, so the skill was copied instead");
    return { root, directory, linked: false, warnings };
  }
  return { root, directory, linked: true, warnings };
}
async function linkDirectory(directory, source) {
  await mkdir2(path8.dirname(directory), { recursive: true });
  const type = process.platform === "win32" ? "junction" : "dir";
  await symlink(path8.resolve(source), directory, type);
}
async function writeBundle(request) {
  if (!isSkillName(request.name)) {
    throw new Error("install: name must be kebab-case");
  }
  const destination = await resolveDestination(request);
  const warnings = [...request.bundle.warnings, ...destination.warnings];
  const link = await lstat3(destination.directory).catch(() => void 0);
  const existing = await stat6(destination.directory).catch(() => void 0);
  if (link !== void 0 && existing === void 0) {
    await rm(destination.directory, { force: true });
  } else if (existing !== void 0) {
    if (!(existing.isDirectory() && await isEmptyElsewhere(destination.directory))) {
      return { installed: [], skipped: [{ name: request.name, reason: "exists" }], warnings: [] };
    }
    await rm(destination.directory, { recursive: true, force: true });
  }
  if (destination.linked) {
    const source = request.linkSource;
    if (source === void 0 || source === null) throw new Error("install: a link install needs a source folder");
    await linkDirectory(destination.directory, source);
    const sourceName = path8.basename(path8.resolve(source));
    if (sourceName !== request.name) {
      warnings.push(
        `install: linked as "${request.name}" but SKILL.md still lives in "${sourceName}"; the link was not rewritten`
      );
    }
    return {
      installed: [{ name: request.name, path: path8.join(destination.directory, "SKILL.md") }],
      skipped: [],
      warnings
    };
  }
  const { files, note } = normalizeSkillFile(request.bundle.files, request.name);
  if (note !== null) warnings.push(note);
  await mkdir2(destination.directory, { recursive: true });
  for (const file of files) {
    const target = path8.resolve(destination.directory, file.relativePath);
    if (!target.startsWith(path8.resolve(destination.directory) + path8.sep) && target !== path8.resolve(destination.directory)) {
      throw new Error(`install: refusing to write outside the bundle: ${file.relativePath}`);
    }
    await mkdir2(path8.dirname(target), { recursive: true });
    await writeFile(target, file.data);
  }
  return {
    installed: [{ name: request.name, path: path8.join(destination.directory, "SKILL.md") }],
    skipped: [],
    warnings
  };
}

// src/host/routes/http.ts
function writeJson(response, status, body) {
  const payload = JSON.stringify(body);
  response.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "content-length": Buffer.byteLength(payload)
  });
  response.end(payload);
}
async function readJsonBody(request, maxBytes) {
  const chunks = [];
  let total = 0;
  for await (const chunk of request) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buffer.length;
    if (total > maxBytes) return null;
    chunks.push(buffer);
  }
  if (total === 0) return null;
  try {
    const parsed = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return null;
    return parsed;
  } catch {
    return null;
  }
}
function queryParam(parameter, name2) {
  const value = parameter.get(name2);
  return value === null || value === "" ? void 0 : value;
}
var RouteError = class extends Error {
  status;
  constructor(status, message) {
    super(message);
    this.name = "RouteError";
    this.status = status;
  }
};
function messageOf4(error) {
  return error instanceof Error ? error.message : String(error);
}

// src/host/routes/index.ts
function asWorkspace(raw) {
  if (typeof raw !== "string" || raw.trim() === "") return void 0;
  const value = raw.trim();
  if (!path9.isAbsolute(value)) return void 0;
  return path9.resolve(value);
}
async function resolveWorkspace(deps, raw) {
  const explicit = asWorkspace(raw);
  if (explicit !== void 0) return explicit;
  return deps.defaultWorkspace();
}
function createRoutes(deps) {
  const wrap = (handler) => async (request, response) => {
    try {
      await handler(request, response, new URL(request.url ?? "/", "http://localhost"));
    } catch (error) {
      if (error instanceof RouteError) {
        writeJson(response, error.status, { error: error.message });
        return;
      }
      deps.warn(error);
      writeJson(response, 500, { error: messageOf4(error) });
    }
  };
  const list = wrap(async (_request, response, url) => {
    await deps.settingsReady;
    deps.invalidate();
    await deps.lifecycle.run();
    const workspace = await resolveWorkspace(deps, queryParam(url.searchParams, "workspace"));
    await deps.storeReady;
    writeJson(response, 200, await deps.catalog.build(workspace));
  });
  const workspaces = wrap(async (_request, response, url) => {
    await deps.settingsReady;
    deps.invalidate();
    const workspace = await resolveWorkspace(deps, queryParam(url.searchParams, "workspace"));
    writeJson(response, 200, {
      workspace,
      workspaces: await deps.catalog.workspaces(workspace)
    });
  });
  const settings = wrap(async (request, response) => {
    await deps.settingsReady;
    if (request.method === "POST") {
      const body = await readJsonBody(request, JSON_BODY_MAX);
      if (body === null) throw new RouteError(400, "invalid JSON body");
      const parsed = parseSettingsPatch(body);
      if (!parsed.ok) throw new RouteError(400, parsed.error);
      writeJson(response, 200, await deps.settingsStore.update(parsed.patch));
      return;
    }
    await deps.lifecycle.run();
    writeJson(response, 200, deps.settingsStore.get());
  });
  const restore = wrap(async (request, response) => {
    const body = await readJsonBody(request, JSON_BODY_MAX);
    if (body === null) throw new RouteError(400, "invalid JSON body");
    const rawRoot = body["root"];
    if (typeof rawRoot !== "string" || !path9.isAbsolute(rawRoot)) {
      throw new RouteError(400, "root must be an absolute path");
    }
    const decision = body["restore"];
    if (typeof decision !== "boolean") throw new RouteError(400, "restore must be a boolean");
    await deps.storeReady;
    await deps.settingsReady;
    await deps.lifecycle.decide(path9.resolve(rawRoot), decision);
    deps.invalidate();
    writeJson(response, 200, { root: path9.resolve(rawRoot), restored: decision });
  });
  const cleanup = wrap(async (request, response) => {
    await deps.storeReady;
    await deps.settingsReady;
    if (request.method === "POST") {
      const body = await readJsonBody(request, JSON_BODY_MAX);
      if (body === null) throw new RouteError(400, "invalid JSON body");
      const kind = body["kind"];
      if (kind !== "missing-roots" && kind !== "stale-skills") {
        throw new RouteError(400, "kind must be 'missing-roots' or 'stale-skills'");
      }
      const result = await deps.cleanup.remove(kind);
      deps.invalidate();
      writeJson(response, 200, result);
      return;
    }
    await deps.lifecycle.run();
    writeJson(response, 200, await deps.cleanup.report());
  });
  const read = wrap(async (_request, response, url) => {
    const name2 = queryParam(url.searchParams, "name");
    const skillPath = queryParam(url.searchParams, "path");
    if (name2 === void 0 || !isSkillName(name2) || skillPath === void 0) {
      throw new RouteError(400, "expected ?name=&path=");
    }
    const workspace = await resolveWorkspace(deps, queryParam(url.searchParams, "workspace"));
    const skill = await deps.catalog.find(workspace, name2, skillPath);
    if (skill === void 0) throw new RouteError(404, "skill not found at that path");
    if (skill.path === null) throw new RouteError(400, "this skill has no editable file");
    const parsed = parseFrontmatter(await readFile4(skill.path, "utf8"));
    const payload = {
      name: skill.name,
      path: skill.path,
      description: skill.description,
      whenToUse: skill.whenToUse,
      content: parsed.body,
      fileWritable: skill.fileWritable,
      overrideWritable: skill.overrideWritable
    };
    writeJson(response, 200, payload);
  });
  const browse = wrap(async (_request, response, url) => {
    const requested = queryParam(url.searchParams, "path");
    const target = requested === void 0 ? process.env["USERPROFILE"] ?? process.env["HOME"] ?? process.cwd() : asWorkspace(requested);
    if (target === void 0) throw new RouteError(400, "path must be absolute");
    const info = await stat7(target).catch(() => void 0);
    if (info === void 0 || !info.isDirectory()) throw new RouteError(404, "not a directory");
    const entries = [];
    for (const entry of await readdir4(target, { withFileTypes: true })) {
      if (entry.isDirectory()) {
        entries.push({ name: entry.name, path: path9.join(target, entry.name) });
        continue;
      }
      if (!entry.isSymbolicLink()) continue;
      const real = await stat7(path9.join(target, entry.name)).catch(() => void 0);
      if (real?.isDirectory() === true) entries.push({ name: entry.name, path: path9.join(target, entry.name) });
    }
    entries.sort((a, b) => a.name.localeCompare(b.name));
    const crumbs = [];
    let cursor = path9.resolve(target);
    for (; ; ) {
      crumbs.unshift({ name: path9.basename(cursor) || cursor, path: cursor });
      const parent = path9.dirname(cursor);
      if (parent === cursor) break;
      cursor = parent;
    }
    const payload = {
      path: path9.resolve(target),
      crumbs,
      entries,
      hasSkill: existsSync(path9.join(target, "SKILL.md"))
    };
    writeJson(response, 200, payload);
  });
  const requireSkill = async (workspace, name2, skillPath) => {
    if (!isSkillName(name2)) throw new RouteError(400, "name must be kebab-case");
    if (typeof skillPath !== "string" || skillPath.trim() === "") {
      throw new RouteError(400, "path is required");
    }
    const skill = await deps.catalog.find(workspace, name2, skillPath);
    if (skill === void 0) throw new RouteError(404, "skill not found at that path");
    return skill;
  };
  const setGlobal = wrap(async (request, response) => {
    const body = await readJsonBody(request, JSON_BODY_MAX);
    if (body === null) throw new RouteError(400, "invalid JSON body");
    const { name: name2, path: skillPath, enabled } = body;
    if (typeof enabled !== "boolean") throw new RouteError(400, "expected { name, path, enabled }");
    const workspace = await resolveWorkspace(deps, body["workspace"]);
    const skill = await requireSkill(workspace, String(name2), skillPath);
    if (!skill.fileWritable || skill.path === null) throw new RouteError(400, "this skill has no writable file");
    const text = await readFile4(skill.path, "utf8");
    await writeFile2(skill.path, withModelInvocation(text, enabled), "utf8");
    deps.invalidate();
    writeJson(response, 200, { ok: true, name: skill.name, path: skill.path, enabled });
  });
  const setOverride = wrap(async (request, response) => {
    const body = await readJsonBody(request, JSON_BODY_MAX);
    if (body === null) throw new RouteError(400, "invalid JSON body");
    const { name: name2, override } = body;
    if (!isSkillName(String(name2))) throw new RouteError(400, "name must be kebab-case");
    if (override !== "enabled" && override !== "disabled" && override !== "default") {
      throw new RouteError(400, "expected override: 'enabled' | 'disabled' | 'default'");
    }
    const workspace = await resolveWorkspace(deps, body["workspace"]);
    const scope = await canonicalWorkspaceRoot(workspace);
    if (deps.lifecycle.isPaused(scope)) {
      throw new RouteError(409, "this workspace has a retired configuration; restore or discard it first");
    }
    if (override === "enabled") {
      const skill = await deps.catalog.find(workspace, String(name2));
      if (skill === void 0) throw new RouteError(404, "skill not found");
      if (!skill.hasFile) {
        throw new RouteError(400, "this skill is provider-backed, so it cannot be enabled per workspace");
      }
    }
    const memory = {};
    if (typeof body["description"] === "string" && body["description"] !== "") {
      Object.assign(memory, { description: body["description"] });
    }
    if (typeof body["whenToUse"] === "string" && body["whenToUse"] !== "") {
      Object.assign(memory, { whenToUse: body["whenToUse"] });
    }
    if (typeof body["provider"] === "string" && body["provider"] !== "") {
      Object.assign(memory, { provider: body["provider"] });
    }
    if (typeof body["path"] === "string" && body["path"] !== "") {
      Object.assign(memory, { path: body["path"] });
    }
    if (isSkillSource(body["source"])) {
      Object.assign(memory, { source: body["source"] });
    }
    await deps.storeReady;
    await deps.store.set(workspace, String(name2), override, memory);
    deps.invalidate();
    writeJson(response, 200, { ok: true, name: name2, workspace, override });
  });
  const create = wrap(async (request, response) => {
    const body = await readJsonBody(request, JSON_BODY_MAX);
    if (body === null) throw new RouteError(400, "invalid JSON body");
    const { target, name: name2, description, whenToUse, content } = body;
    if (target !== "global" && target !== "workspace") throw new RouteError(400, "target must be 'global' or 'workspace'");
    if (!isSkillName(String(name2))) throw new RouteError(400, "name must be kebab-case");
    if (typeof description !== "string" || description.trim() === "") throw new RouteError(400, "description is required");
    const bodyText = typeof content === "string" ? content : "";
    if (bodyText.length > CONTENT_MAX) throw new RouteError(400, `content exceeds ${CONTENT_MAX} bytes`);
    const home = body["home"] === void 0 ? "dsh" : body["home"];
    if (!isInstallHome(home)) throw new RouteError(400, "home must be 'dsh' or 'agents'");
    const workspace = await resolveWorkspace(deps, body["workspace"]);
    const root = destinationRoot({
      target,
      workspaceRoot: workspace,
      dshHome: deps.dshHome,
      agentsHome: deps.agentsHome,
      home
    });
    const directory = path9.join(root, String(name2));
    if (existsSync(directory)) throw new RouteError(409, `skill '${String(name2)}' already exists`);
    await mkdir3(directory, { recursive: true });
    const data = { name: name2, description: description.trim() };
    if (typeof whenToUse === "string" && whenToUse.trim() !== "") data["whenToUse"] = whenToUse.trim();
    const text = serializeFrontmatter({
      data,
      body: bodyText === "" ? `# ${String(name2)}

${description.trim()}
` : bodyText,
      hasFrontmatter: true
    });
    const filePath = path9.join(directory, "SKILL.md");
    await writeFile2(filePath, text, "utf8");
    deps.invalidate();
    writeJson(response, 200, { ok: true, name: name2, path: filePath, root });
  });
  const update = wrap(async (request, response) => {
    const body = await readJsonBody(request, JSON_BODY_MAX);
    if (body === null) throw new RouteError(400, "invalid JSON body");
    const { name: name2, description, whenToUse, content } = body;
    if (typeof description !== "string" || description.trim() === "") throw new RouteError(400, "description is required");
    const bodyText = typeof content === "string" ? content : "";
    if (bodyText.length > CONTENT_MAX) throw new RouteError(400, `content exceeds ${CONTENT_MAX} bytes`);
    const workspace = await resolveWorkspace(deps, body["workspace"]);
    const skill = await requireSkill(workspace, String(name2), body["path"]);
    if (!skill.fileWritable || skill.path === null) throw new RouteError(400, "this skill file cannot be edited");
    const parsed = parseFrontmatter(await readFile4(skill.path, "utf8"));
    const data = { ...parsed.data, name: skill.name, description: description.trim() };
    if (typeof whenToUse === "string" && whenToUse.trim() !== "") data["whenToUse"] = whenToUse.trim();
    else delete data["whenToUse"];
    await writeFile2(skill.path, serializeFrontmatter({ data, body: bodyText, hasFrontmatter: true }), "utf8");
    deps.invalidate();
    writeJson(response, 200, { ok: true, name: skill.name, path: skill.path });
  });
  const remove = wrap(async (request, response) => {
    const body = await readJsonBody(request, JSON_BODY_MAX);
    if (body === null) throw new RouteError(400, "invalid JSON body");
    const { name: name2 } = body;
    const workspace = await resolveWorkspace(deps, body["workspace"]);
    const skill = await requireSkill(workspace, String(name2), body["path"]);
    if (!skill.hasFile) throw new RouteError(400, "provider-backed skills cannot be deleted here");
    const target = skill.dir ?? skill.path;
    if (target === null) throw new RouteError(400, "this skill has no file to delete");
    if (skill.linked) {
      await rm2(target, { recursive: true, force: true });
      deps.invalidate();
      writeJson(response, 200, { ok: true, name: skill.name, trashed: target, unlinked: true });
      return;
    }
    const trash = path9.join(path9.dirname(target), ".trash");
    await mkdir3(trash, { recursive: true });
    const stamp = (/* @__PURE__ */ new Date()).toISOString().replace(/[:.]/g, "-");
    const moved = path9.join(trash, `${skill.name}-${stamp}`);
    await rename2(target, moved);
    deps.invalidate();
    writeJson(response, 200, { ok: true, name: skill.name, trashed: moved });
  });
  const installPolicy = (target, rawHome, rawMode) => {
    if (rawHome !== void 0 && !isInstallHome(rawHome)) {
      throw new RouteError(400, "home must be 'dsh' or 'agents'");
    }
    if (rawMode !== void 0 && !isInstallMode(rawMode)) {
      throw new RouteError(400, "mode must be 'copy' or 'link'");
    }
    const fallback = installDefaultFor(deps.settingsStore.get(), target);
    return {
      home: isInstallHome(rawHome) ? rawHome : fallback.home,
      mode: isInstallMode(rawMode) ? rawMode : fallback.mode
    };
  };
  const installItems = (raw) => {
    if (!Array.isArray(raw) || raw.length === 0) return [];
    const items = [];
    for (const entry of raw) {
      const record = typeof entry === "object" && entry !== null ? entry : {};
      const sourcePath = typeof record["sourcePath"] === "string" ? record["sourcePath"].trim() : "";
      const name2 = typeof record["name"] === "string" ? record["name"].trim() : "";
      if (!isSkillName(name2)) throw new RouteError(400, "every install item needs a kebab-case name");
      items.push({ sourcePath, name: name2 });
    }
    return items;
  };
  const detect = wrap(async (request, response) => {
    await deps.settingsReady;
    const body = await readJsonBody(request, INSTALL_BODY_MAX);
    if (body === null) throw new RouteError(400, "invalid JSON body, or the archive exceeds the size limit");
    const sourceType = body["sourceType"];
    let scan;
    try {
      if (sourceType === "folder") {
        const folderPath = typeof body["folderPath"] === "string" ? body["folderPath"].trim() : "";
        if (folderPath === "") throw new Error("install: no folder was provided");
        scan = await detectInFolder(folderPath, typeof body["hintName"] === "string" ? body["hintName"] : void 0);
      } else if (sourceType === "zip") {
        const encoded = typeof body["zipBase64"] === "string" ? body["zipBase64"] : "";
        if (encoded === "") throw new Error("install: no archive was provided");
        scan = await detectInZip(Buffer.from(encoded, "base64"));
      } else if (sourceType === "github") {
        const githubUrl = typeof body["githubUrl"] === "string" ? body["githubUrl"].trim() : "";
        if (githubUrl === "") throw new Error("install: no URL was provided");
        scan = await detectInGithub(githubUrl);
      } else {
        throw new RouteError(400, "sourceType must be 'github', 'folder' or 'zip'");
      }
    } catch (error) {
      if (error instanceof RouteError) throw error;
      throw new RouteError(400, messageOf4(error));
    }
    const payload = {
      skills: scan.skills,
      warnings: scan.warnings,
      source: scan.source
    };
    writeJson(response, 200, payload);
  });
  const install = wrap(async (request, response) => {
    await deps.settingsReady;
    const body = await readJsonBody(request, INSTALL_BODY_MAX);
    if (body === null) throw new RouteError(400, "invalid JSON body, or the archive exceeds the size limit");
    const { target, sourceType } = body;
    if (target !== "global" && target !== "workspace") throw new RouteError(400, "target must be 'global' or 'workspace'");
    if (sourceType !== "github" && sourceType !== "folder" && sourceType !== "zip") {
      throw new RouteError(400, "sourceType must be 'github', 'folder' or 'zip'");
    }
    const workspace = await resolveWorkspace(deps, body["workspace"]);
    const policy = installPolicy(target, body["home"], body["mode"]);
    let source = null;
    let githubBundle = null;
    const folderPath = typeof body["folderPath"] === "string" ? body["folderPath"].trim() : "";
    const zipBase64 = typeof body["zipBase64"] === "string" ? body["zipBase64"] : "";
    try {
      if (sourceType === "github") {
        githubBundle = await prepareFromGithub(String(body["githubUrl"] ?? ""));
      } else if (sourceType === "folder") {
        source = await openFolderSource(folderPath);
      } else {
        if (zipBase64 === "") throw new Error("install: no archive was provided");
        source = openZipSource(Buffer.from(zipBase64, "base64"));
      }
    } catch (error) {
      throw new RouteError(400, messageOf4(error));
    }
    const installOne = async (name2, bundle, linkSource) => writeBundle({
      target,
      workspaceRoot: workspace,
      name: name2,
      bundle,
      dshHome: deps.dshHome,
      agentsHome: deps.agentsHome,
      home: policy.home,
      mode: policy.mode,
      linkSource
    });
    const installed = [];
    const skipped = [];
    const warnings = [];
    const absorb = (result) => {
      installed.push(...result.installed);
      skipped.push(...result.skipped);
      warnings.push(...result.warnings);
    };
    if (githubBundle !== null) {
      const name2 = String(body["name"] ?? "");
      if (!isSkillName(name2)) throw new RouteError(400, "name must be kebab-case");
      absorb(await installOne(name2, githubBundle, null));
    } else if (source !== null) {
      const items = installItems(body["items"]);
      const linkTargetOf = (sourcePath) => {
        if (sourceType !== "folder" || folderPath === "") return null;
        const root = path9.resolve(folderPath);
        const relative = sourcePath === "" || sourcePath === "." ? "" : sourcePath;
        return relative === "" ? root : path9.join(root, relative);
      };
      try {
        if (items.length > 0) {
          for (const item of items) {
            absorb(
              await installOne(item.name, await source.prepare(item.sourcePath), linkTargetOf(item.sourcePath))
            );
          }
        } else {
          const name2 = String(body["name"] ?? "");
          if (!isSkillName(name2)) throw new RouteError(400, "name must be kebab-case");
          const scan = await source.scan();
          const only = scan.skills[0];
          if (only === void 0) throw new Error("install: the source contains no SKILL.md");
          absorb(await installOne(name2, await source.prepare(only.dir), linkTargetOf(only.dir)));
        }
      } catch (error) {
        if (error instanceof RouteError) throw error;
        throw new RouteError(400, messageOf4(error));
      }
    }
    deps.invalidate();
    writeJson(response, 200, { installed, skipped, warnings });
  });
  const health = wrap(async (_request, response) => {
    writeJson(response, 200, { ok: true, plugin: "skill-manager", version: VERSION });
  });
  const table = [
    { path: ROUTES.health, handler: health },
    { path: ROUTES.list, handler: list },
    { path: ROUTES.workspaces, handler: workspaces },
    { path: ROUTES.settings, handler: settings },
    { path: ROUTES.restore, handler: restore },
    { path: ROUTES.cleanup, handler: cleanup },
    { path: ROUTES.read, handler: read },
    { path: ROUTES.browse, handler: browse },
    { path: ROUTES.setGlobal, handler: setGlobal },
    { path: ROUTES.setOverride, handler: setOverride },
    { path: ROUTES.create, handler: create },
    { path: ROUTES.update, handler: update },
    { path: ROUTES.delete, handler: remove },
    { path: ROUTES.install, handler: install },
    { path: ROUTES.detect, handler: detect }
  ];
  return table.map((route) => ({ kind: "exact", path: route.path, auth: "anonymous", handler: route.handler }));
}

// src/host/store/settings-store.ts
import { readFile as readFile5, stat as stat8 } from "node:fs/promises";
var MAX_FILE_BYTES2 = 256 * 1024;
var SettingsStore = class {
  filePath;
  current = DEFAULT_SETTINGS;
  loaded = false;
  lastError = null;
  /** Serializes writes so two panels cannot interleave a read-modify-write. */
  queue = Promise.resolve();
  /**
   * @param options.filePath - where the document lives; null keeps it memory-only.
   */
  constructor(options) {
    this.filePath = options.filePath;
  }
  /** The most recent load or write problem, for diagnostics. */
  get error() {
    return this.lastError;
  }
  /** The current preferences. Safe before {@link load}: defaults are in place. */
  get() {
    return this.current;
  }
  /**
   * Read the durable document. Idempotent.
   *
   * @returns resolves when the in-memory view matches disk (or the defaults on failure).
   */
  async load() {
    if (this.loaded) return;
    this.loaded = true;
    if (this.filePath === null) return;
    let text;
    try {
      const info = await stat8(this.filePath);
      if (info.size > MAX_FILE_BYTES2) {
        this.lastError = `settings file is too large (${info.size} bytes)`;
        return;
      }
      text = await readFile5(this.filePath, "utf8");
    } catch (error) {
      if (isMissing3(error)) return;
      this.lastError = messageOf5(error);
      return;
    }
    try {
      this.current = sanitizeSettings(JSON.parse(text));
    } catch (error) {
      this.lastError = messageOf5(error);
      this.current = DEFAULT_SETTINGS;
    }
  }
  /**
   * Merge a validated patch and persist it.
   *
   * The write is queued so two callers cannot lose each other's change, and the
   * in-memory value only advances after the document reached disk.
   *
   * @param patch - the fields to change.
   * @returns the resulting preferences.
   */
  async update(patch) {
    const run = async () => {
      const next2 = mergeSettings(this.current, patch);
      if (this.filePath !== null) {
        const document = { version: SETTINGS_VERSION, ...next2 };
        await writeDocumentAtomic(this.filePath, `${JSON.stringify(document, null, 2)}
`);
      }
      this.current = next2;
    };
    const next = this.queue.then(run, run);
    this.queue = next.then(
      () => void 0,
      () => void 0
    );
    await next;
    return this.current;
  }
};
function isMissing3(error) {
  return typeof error === "object" && error !== null && error.code === "ENOENT";
}
function messageOf5(error) {
  return error instanceof Error ? error.message : String(error);
}

// src/host/workspace-choice.ts
import path10 from "node:path";
function chooseDefaultWorkspace(input) {
  const roots = input.registry.filter((root) => typeof root === "string" && root !== "");
  const first = roots[0] ?? null;
  if (input.rule !== "latest-session") return first;
  const cwd = input.sessionCwd;
  if (cwd === null || cwd === "" || !path10.isAbsolute(cwd)) return first;
  const wanted = normalizeWorkspaceRoot(cwd);
  for (const root of roots) {
    if (normalizeWorkspaceRoot(root) === wanted) return root;
  }
  return cwd;
}

// src/host/index.ts
var name = "skill-manager";
var inject = ["webServer", "skills", "sessions", "workspaceRegistry"];
function resolveHome(explicit, envName, folder) {
  if (typeof explicit === "string" && explicit !== "") return explicit;
  const fromEnv = process.env[envName];
  if (typeof fromEnv === "string" && fromEnv !== "") return fromEnv;
  return path11.join(homedir(), folder);
}
function messageOf6(error) {
  return error instanceof Error ? error.message : String(error);
}
function apply(ctx, config = {}) {
  if (config.enabled === false) return;
  const dshHome = resolveHome(config.dshHome, "DSH_HOME", ".dsh");
  const agentsHome = resolveHome(config.agentsHome, "DSH_AGENTS_HOME", ".agents");
  const warn = (error) => {
    try {
      ctx.logger?.warn(error);
    } catch {
    }
  };
  const store = new OverrideStore({ filePath: path11.join(dshHome, STATE_DIR_NAME, OVERRIDE_FILE_NAME) });
  const storeReady = store.load().catch((error) => warn(`skill-manager: cannot load overrides: ${messageOf6(error)}`));
  const settingsStore = new SettingsStore({ filePath: path11.join(dshHome, STATE_DIR_NAME, SETTINGS_FILE_NAME) });
  const settingsReady = settingsStore.load().catch(
    (error) => warn(`skill-manager: cannot load settings: ${messageOf6(error)}`)
  );
  const customSkillDirs = () => {
    const collected = /* @__PURE__ */ new Set();
    for (const dir of config.customSkillDirs ?? []) {
      if (typeof dir === "string" && dir.trim() !== "") collected.add(dir.trim());
    }
    const loader = getLoader(ctx);
    for (const entry of loader?.entries() ?? []) {
      if (entry.name !== "@deepseek-ai/dsh-skill-filesystem") continue;
      const dirs = entry.config?.customSkillDirs;
      if (!Array.isArray(dirs)) continue;
      for (const dir of dirs) if (typeof dir === "string" && dir !== "") collected.add(dir);
    }
    return [...collected];
  };
  const registryEntries = () => {
    const rows = [];
    try {
      for (const workspace of ctx.workspaceRegistry?.list() ?? []) {
        if (typeof workspace.path !== "string" || workspace.path === "") continue;
        rows.push({
          root: workspace.path,
          name: typeof workspace.title === "string" && workspace.title !== "" ? workspace.title : path11.basename(workspace.path),
          ...typeof workspace.id === "string" && workspace.id !== "" ? { id: workspace.id } : {}
        });
      }
    } catch (error) {
      warn(`skill-manager: cannot list workspaces: ${messageOf6(error)}`);
    }
    return rows;
  };
  const listWorkspaces = () => {
    const rows = [];
    const seen = /* @__PURE__ */ new Set();
    const push = (root, name2, registered) => {
      if (typeof root !== "string" || root === "") return;
      const key = root.replace(/[\\/]+$/, "").toLowerCase();
      if (seen.has(key)) return;
      seen.add(key);
      rows.push({ root, name: typeof name2 === "string" && name2 !== "" ? name2 : path11.basename(root), registered });
    };
    for (const entry of registryEntries()) push(entry.root, entry.name, true);
    try {
      for (const session of ctx.sessions?.list() ?? []) push(session.header?.cwd, void 0, false);
    } catch {
    }
    return rows;
  };
  const isLive = (workspaceRoot) => {
    const wanted = normalizeWorkspaceRoot(workspaceRoot);
    try {
      for (const session of ctx.sessions?.list() ?? []) {
        const cwd = session.header?.cwd;
        if (typeof cwd !== "string" || cwd === "") continue;
        if (normalizeWorkspaceRoot(cwd) === wanted) return true;
      }
    } catch {
    }
    return false;
  };
  const newestSessionCwd = () => {
    let best = null;
    try {
      for (const session of ctx.sessions?.list() ?? []) {
        const cwd = session.header?.cwd;
        const at = session.header?.createdAt;
        if (typeof cwd !== "string" || cwd === "") continue;
        if (typeof at !== "number" || !Number.isFinite(at)) continue;
        if (best === null || at > best.at) best = { cwd, at };
      }
    } catch {
    }
    return best?.cwd ?? null;
  };
  const sessionCwds = () => {
    const seen = /* @__PURE__ */ new Set();
    try {
      for (const session of ctx.sessions?.list() ?? []) {
        const cwd = session.header?.cwd;
        if (typeof cwd === "string" && cwd !== "") seen.add(cwd);
      }
    } catch {
    }
    return [...seen];
  };
  const defaultWorkspace = () => {
    const chosen = chooseDefaultWorkspace({
      rule: settingsStore.get().workspaceRule,
      registry: registryEntries().map((entry) => entry.root),
      sessionCwd: newestSessionCwd()
    });
    return chosen === null ? process.cwd() : path11.resolve(chosen);
  };
  const providedRows = async (workspaceRoot) => {
    try {
      const snapshot = await ctx.skills.snapshot({ cwd: workspaceRoot });
      const rows = [];
      for (const skill of snapshot.skills) {
        if (skill.provider === "filesystem" || skill.provider === "skill-manager-overrides") continue;
        rows.push({
          name: skill.name,
          description: skill.description,
          whenToUse: skill.whenToUse ?? null,
          path: skill.path ?? null,
          dir: skill.resourceBase?.kind === "directory" ? skill.resourceBase.path : null,
          source: "builtin",
          provider: skill.provider,
          modelInvocable: skill.invocation.modelInvocable,
          userInvocable: skill.invocation.userInvocable
        });
      }
      return { rows, complete: snapshot.complete };
    } catch (error) {
      warn(`skill-manager: registry snapshot failed: ${messageOf6(error)}`);
      return { rows: [], complete: false };
    }
  };
  const skillHomes = () => resolveRoots({
    dshHome,
    agentsHome,
    customSkillDirs: customSkillDirs(),
    workspaceRoot: null
  }).map((spec) => spec.root);
  const lifecycle = createLifecycle({
    store,
    settings: settingsStore,
    registry: () => registryEntries().map((entry) => ({
      root: entry.root,
      title: entry.name,
      ...entry.id !== void 0 ? { id: entry.id } : {}
    })),
    sessionCwds,
    now: () => Date.now(),
    warn
  });
  const lifecycleReady = Promise.all([storeReady, settingsReady]).then(() => lifecycle.run()).catch((error) => warn(`skill-manager: lifecycle failed: ${messageOf6(error)}`));
  const cleanup = createCleanup({ store, settings: settingsStore, now: () => Date.now() });
  const catalog = createCatalog({
    dshHome,
    agentsHome,
    customSkillDirs,
    store,
    paused: (workspaceRoot) => lifecycle.isPaused(workspaceRoot),
    restorable: (workspaceRoot) => lifecycle.restorable(workspaceRoot),
    providedRows,
    listWorkspaces,
    isLive,
    warn
  });
  let provider = null;
  const invalidate = () => {
    try {
      provider?.invalidate();
    } catch (error) {
      warn(`skill-manager: invalidate failed: ${messageOf6(error)}`);
    }
    try {
      ctx.emit("skills/change");
    } catch {
    }
  };
  const readSkill = async (skillName, filePath) => {
    try {
      const { readFile: readFile6 } = await import("node:fs/promises");
      const parsed = parseFrontmatter(await readFile6(filePath, "utf8"));
      const rawDescription = parsed.data["description"];
      const description = typeof rawDescription === "string" && rawDescription.trim() !== "" ? rawDescription.trim() : skillName;
      const rawWhenToUse = parsed.data["whenToUse"] ?? parsed.data["when-to-use"];
      const whenToUse = typeof rawWhenToUse === "string" && rawWhenToUse.trim() !== "" ? rawWhenToUse.trim() : void 0;
      return { description, whenToUse, content: parsed.body, path: filePath };
    } catch (error) {
      warn(`skill-manager: cannot read '${skillName}' at ${filePath}: ${messageOf6(error)}`);
      return void 0;
    }
  };
  ctx.effect(() => {
    try {
      provider = registerOverrideProvider(
        { skills: ctx.skills },
        {
          store,
          readSkill,
          homes: skillHomes,
          paused: (workspaceRoot) => lifecycle.isPaused(workspaceRoot),
          ready: lifecycleReady,
          warn
        }
      );
    } catch (error) {
      warn(`skill-manager: override provider registration failed: ${messageOf6(error)}`);
      provider = null;
    }
    return () => {
      try {
        provider?.dispose();
      } catch {
      }
      provider = null;
    };
  }, "skill-manager: override provider");
  ctx.effect(() => {
    const off = ctx.on?.("domain/changed", (payload) => {
      const domain = payload?.domain;
      if (domain !== "workspace") return;
      invalidate();
      void lifecycle.run();
    });
    return () => {
      if (typeof off === "function") off();
    };
  }, "skill-manager: workspace registry changes");
  ctx.effect(() => {
    const routes = createRoutes({
      catalog,
      store,
      storeReady,
      settingsStore,
      settingsReady,
      lifecycle,
      cleanup,
      dshHome,
      agentsHome,
      defaultWorkspace,
      invalidate,
      warn
    });
    const disposers = routes.map((route) => ctx.webServer.register(route));
    return () => {
      for (const dispose of disposers.splice(0)) dispose();
    };
  }, "skill-manager: routes");
}
var index_default = { name, inject, apply };
export {
  apply,
  index_default as default,
  inject,
  name
};
