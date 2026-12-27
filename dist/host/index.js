// src/host/index.ts
import { homedir as homedir3 } from "node:os";
import path24 from "node:path";

// src/shared/mcp-constants.ts
var MCP_NAME_RE = /^[A-Za-z0-9_-]{1,32}$/;
var MCP_NAME_MAX = 32;
function isMcpName(value) {
  return typeof value === "string" && MCP_NAME_RE.test(value);
}
var MCP_OVERRIDE_PREFIX = "mcp:";
function mcpOverrideKey(name2) {
  return `${MCP_OVERRIDE_PREFIX}${name2}`;
}
function credentialRefOf(key) {
  let ref = key.replace(/[^A-Za-z0-9_]/g, "_");
  if (!/^[A-Za-z_]/.test(ref)) ref = `MCP_${ref}`;
  return ref;
}
var MCP_FILE_NAME = "mcp.json";
var MCP_FORMAT_VERSION = 1;
var MCP_FILE_MAX = 1024 * 1024;
var MCP_BODY_MAX = 128 * 1024;
var MCP_DESCRIPTION_MAX = 400;
var MCP_PROBE_LIMITS = {
  /** Whole-probe budget in milliseconds. */
  timeoutMs: 2e4,
  /** Tool-list pages to read. */
  maxPages: 10,
  /** Tool names to report. */
  maxToolNames: 200
};
function mcpToolPrefix(name2) {
  return `mcp__${name2}__`;
}

// src/shared/constants.ts
var API_PREFIX = "/api/dsh-plugin-manager";
var VERSION = "0.7.0";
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
  health: `${API_PREFIX}/health`,
  // The custom MCP module. It manages only servers this plugin defined itself:
  // an official connector has no row here, so nothing under `/mcp` can reach one.
  mcpList: `${API_PREFIX}/mcp/list`,
  mcpSave: `${API_PREFIX}/mcp/save`,
  mcpDelete: `${API_PREFIX}/mcp/delete`,
  mcpSetGlobal: `${API_PREFIX}/mcp/set-global`,
  mcpSetOverride: `${API_PREFIX}/mcp/set-override`,
  mcpProbe: `${API_PREFIX}/mcp/probe`,
  mcpReconnect: `${API_PREFIX}/mcp/reconnect`,
  // The agent module. Cards are markdown role files on disk; the routes under
  // `/agent*` only read, write and copy them, never execute them.
  agents: `${API_PREFIX}/agents`,
  agentRead: `${API_PREFIX}/agent`,
  agentSave: `${API_PREFIX}/agent-save`,
  agentDelete: `${API_PREFIX}/agent-delete`,
  agentCopy: `${API_PREFIX}/agent-copy`,
  agentSetGlobal: `${API_PREFIX}/agent-set-global`,
  agentSetOverride: `${API_PREFIX}/agent-set-override`,
  // The rules module. Like the agent module it only reads, writes and moves
  // markdown files on disk; the model-facing injection is a Host effect, not a
  // route.
  rules: `${API_PREFIX}/rules`,
  ruleRead: `${API_PREFIX}/rule`,
  ruleSave: `${API_PREFIX}/rule-save`,
  ruleDelete: `${API_PREFIX}/rule-delete`,
  ruleSetGlobal: `${API_PREFIX}/rule-set-global`,
  ruleSetOverride: `${API_PREFIX}/rule-set-override`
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

// src/shared/rules-constants.ts
var RULES_PROJECT_DIR = ".dsh";
var RULES_DIR_NAME = "rules";
var RULES_SINGLE_FILES = ["RULES.md", ".dshrules"];
var RULES_MAX_NESTING = 3;
var RULES_BUDGET_BYTES = 32 * 1024;
var RULES_FILE_MAX_BYTES = 256 * 1024;
var RULES_BODY_MAX = 64 * 1024;
var RULES_DESCRIPTION_MAX = 200;
var RULES_TOOL_NAME = "rules_load";
var RULE_NAME_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
function isRuleName(value) {
  return typeof value === "string" && RULE_NAME_RE.test(value);
}
var RULE_ALWAYS_APPLY_KEY = "alwaysApply";
var RULE_DESCRIPTION_KEY = "description";
var RULE_NAME_KEY = "name";
var RULE_DISABLED_KEY = "disabled";
var RULE_OVERRIDE_PREFIX = "rule:";
function ruleOverrideKey(name2) {
  return `${RULE_OVERRIDE_PREFIX}${name2}`;
}
function ruleMentionsIn(text2) {
  const found = [];
  const seen = /* @__PURE__ */ new Set();
  const pattern = /(?:^|[^\w@])@rule:([a-z0-9]+(?:-[a-z0-9]+)*)/g;
  for (const match of text2.matchAll(pattern)) {
    const name2 = match[1];
    if (name2 === void 0 || seen.has(name2)) continue;
    seen.add(name2);
    found.push(name2);
  }
  return found;
}
var RULES_SOURCE_KIND = "dsh-plugin-manager/rules";
var RULES_TRASH_DIR = ".trash";

// src/host/frontmatter/parse.ts
function isNestedBlock(value) {
  return typeof value === "object" && value !== null && Array.isArray(value._block);
}
function unquote(raw) {
  const text2 = raw.trim();
  if (text2.length >= 2) {
    const first = text2[0];
    const last = text2[text2.length - 1];
    if (first === '"' && last === '"' || first === "'" && last === "'") {
      const inner = text2.slice(1, -1);
      return first === '"' ? inner.replace(/\\"/g, '"').replace(/\\\\/g, "\\") : inner.replace(/''/g, "'");
    }
  }
  return text2;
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
function parseFrontmatter(text2) {
  const source = typeof text2 === "string" ? text2 : "";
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
  const text2 = value.trim().toLowerCase();
  if (text2 === "true" || text2 === "yes" || text2 === "on" || text2 === "1") return true;
  if (text2 === "false" || text2 === "no" || text2 === "off" || text2 === "0") return false;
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
function withModelInvocation(text2, enabled) {
  const source = typeof text2 === "string" ? text2 : "";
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
  const { stat: stat14 } = await import("node:fs/promises");
  const start = path.resolve(workspaceRoot);
  const exists2 = async (candidate) => {
    try {
      await stat14(candidate);
      return true;
    } catch {
      return false;
    }
  };
  let cursor = start;
  for (let depth = 0; depth < 64; depth += 1) {
    if (await exists2(path.join(cursor, ".git"))) return cursor;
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
  let text2;
  try {
    text2 = await readFile(instructionPath, "utf8");
  } catch (error) {
    return { warning: `Cannot read ${instructionPath}: ${describeError(error)}` };
  }
  const parsed = parseFrontmatter(text2);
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
import { realpathSync } from "node:fs";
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
function canonicalWorkspaceRootSync(workspaceRoot) {
  try {
    return normalizeWorkspaceRoot(realpathSync.native(path4.resolve(workspaceRoot)));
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
    let text2;
    try {
      const info = await stat2(this.filePath);
      if (info.size > MAX_FILE_BYTES) {
        this.lastError = `overrides file is too large (${info.size} bytes)`;
        return;
      }
      text2 = await readFile2(this.filePath, "utf8");
    } catch (error) {
      if (isMissing2(error)) return;
      this.lastError = messageOf(error);
      return;
    }
    const parsed = parseDocument(text2);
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
  /**
   * Canonical key for a spelling, when one has already been resolved.
   *
   * Falls back to the synchronous canonical (symlink-resolving) form so a lookup
   * through a junction or symlink spelling that has not been seen before still
   * matches a record written under the canonical spelling. Remembering the answer
   * keeps later synchronous lookups cheap.
   */
  keyFor(workspaceRoot) {
    const base = normalizeWorkspaceRoot(workspaceRoot);
    const known = this.aliases.get(base);
    if (known !== void 0) return known;
    const canonical = canonicalWorkspaceRootSync(workspaceRoot);
    this.aliases.set(base, canonical);
    return canonical;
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
   * Remove one override record without touching the workspace's root bookkeeping.
   *
   * `set(..., 'default')` drops the root record when the last override goes, which
   * is right for an explicit user clear but wrong for a cleanup that is only
   * removing one module's record: deleting an MCP definition must not erase a
   * workspace's retirement clock or a pending restore question for its skills.
   *
   * @param workspaceRoot - the workspace the override belongs to.
   * @param name - the override record name to remove.
   * @returns whether a record was removed.
   */
  async removeRecord(workspaceRoot, name2) {
    let removed = false;
    await this.runQueued(async () => {
      const key = await this.canonicalKey(workspaceRoot);
      if (!this.records.delete(recordKey(key, name2))) return;
      removed = true;
      await this.flush();
    });
    return removed;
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
  /**
   * Move one override from an old name to a new name in the same workspace.
   *
   * Used when a definition is renamed: its workspace switch belongs to the
   * definition, not to the spelling of its name, so the new name must inherit it
   * and the old key must not linger for a later server that reuses the old name.
   * An absent old record is a no-op; a record already present at the new key is
   * kept untouched.
   *
   * @param workspaceRoot - the workspace the override belongs to.
   * @param from - the old override record name.
   * @param to - the new override record name.
   */
  async renameKey(workspaceRoot, from, to) {
    await this.runQueued(async () => {
      if (from === to) return;
      const key = await this.canonicalKey(workspaceRoot);
      const fromKey = recordKey(key, from);
      const toKey = recordKey(key, to);
      const record = this.records.get(fromKey);
      if (record === void 0) return;
      if (!this.records.has(toKey)) this.records.set(toKey, { ...record, name: to });
      this.records.delete(fromKey);
      await this.flush();
    });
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
function parseDocument(text2) {
  let parsed;
  try {
    parsed = JSON.parse(text2);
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
      const key = canonicalWorkspaceRootSync(entry.root);
      if (seen.has(key)) continue;
      seen.add(key);
      const exists2 = await stat3(root).then((info) => info.isDirectory()).catch(() => false);
      const activeKey = canonicalWorkspaceRootSync(activeRoot);
      rows.push({
        root,
        name: entry.name !== "" ? entry.name : path5.basename(root) || root,
        active: key === activeKey,
        missing: !exists2
      });
    }
    if (!seen.has(canonicalWorkspaceRootSync(activeRoot)) && deps.isLive(activeRoot)) {
      const exists2 = await stat3(activeRoot).then((info) => info.isDirectory()).catch(() => false);
      rows.unshift({
        root: activeRoot,
        name: path5.basename(activeRoot) || activeRoot,
        active: true,
        missing: !exists2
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
      if (options.enabled !== void 0 && !options.enabled()) return [];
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
      if (options.enabled !== void 0 && !options.enabled()) return void 0;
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
  const { stat: stat14 } = await import("node:fs/promises");
  const roots = [
    path6.join(workspaceRoot, ".dsh", "skills"),
    path6.join(workspaceRoot, ".agents", "skills"),
    ...homes
  ];
  for (const root of roots) {
    for (const candidate of [path6.join(root, name2, "SKILL.md"), path6.join(root, `${name2}.md`)]) {
      const info = await stat14(candidate).catch(() => void 0);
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
function getConfigEditor(context) {
  return optionalService(context, "configEditor", (service) => {
    return typeof service.configuration === "function";
  });
}
function optionalService(context, name2, probe) {
  try {
    const service = context.get(name2, false);
    if (typeof service === "object" && service !== null && probe(service)) return service;
  } catch {
  }
  return void 0;
}
function getSystemPrompt(context) {
  return optionalService(context, "systemPrompt", (service) => {
    const face = service;
    return typeof face.context === "function" && typeof face.getContextOrder === "function";
  });
}
function getMcpClientHost(context) {
  return optionalService(context, "mcpClientHost", (service) => {
    const face = service;
    return typeof face.mount === "function" && typeof face.validate === "function";
  });
}
function getMcpManager(context) {
  return optionalService(context, "mcpManager", (service) => {
    return typeof service.list === "function";
  });
}
function getTools(context) {
  return optionalService(context, "tools", (service) => {
    return typeof service.getAll === "function";
  });
}
function getAgents(context) {
  return optionalService(context, "agents", (service) => {
    return typeof service.list === "function";
  });
}
function getWorkingDirectory(context) {
  return optionalService(context, "workingDirectory", (service) => {
    return typeof service.get === "function";
  });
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
  let queue = Promise.resolve();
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
  const purge = async (workspaceRoot) => {
    if (deps.onPurge !== void 0) {
      try {
        await deps.onPurge(workspaceRoot);
      } catch (error) {
        deps.warn(`skill-manager: purge hook failed for '${workspaceRoot}': ${messageOf2(error)}`);
      }
    }
    await deps.store.deleteRoot(workspaceRoot);
  };
  const reconcile = async () => {
    const registry = await readRegistry();
    const sessions = await liveDirectories();
    registrySnapshot = registry;
    const now = deps.now();
    const retaining = retainMs();
    const known = /* @__PURE__ */ new Map();
    for (const record of deps.store.roots()) known.set(canonicalWorkspaceRootSync(record.root), record);
    for (const record of deps.store.all()) {
      const key = canonicalWorkspaceRootSync(record.workspaceRoot);
      if (!known.has(key)) known.set(key, { root: record.workspaceRoot });
    }
    for (const root of deps.definitionRoots?.() ?? []) {
      const key = canonicalWorkspaceRootSync(root);
      if (known.has(key)) continue;
      known.set(key, { root });
    }
    for (const record of known.values()) {
      const key = canonicalWorkspaceRootSync(record.root);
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
        if (!sessions.has(key)) await purge(record.root);
        continue;
      }
      if (record.retiredAt === void 0) {
        await deps.store.updateRoot(record.root, { retiredAt: now, promptedAt: null });
        continue;
      }
      if (now - record.retiredAt < retaining) continue;
      if (sessions.has(key)) continue;
      await purge(record.root);
    }
  };
  return {
    run() {
      const pass = queue.then(async () => {
        try {
          await reconcile();
        } catch (error) {
          deps.warn(`skill-manager: lifecycle reconciliation failed: ${messageOf2(error)}`);
        }
      });
      queue = pass.then(() => void 0, () => void 0);
      return pass;
    },
    isPaused(workspaceRoot) {
      const record = deps.store.rootOf(workspaceRoot);
      if (record === void 0 || record.retiredAt === void 0) return false;
      return registrySnapshot.has(canonicalWorkspaceRootSync(workspaceRoot));
    },
    restorable(workspaceRoot) {
      const record = deps.store.rootOf(workspaceRoot);
      if (record === void 0 || record.retiredAt === void 0) return null;
      if (!registrySnapshot.has(canonicalWorkspaceRootSync(workspaceRoot))) return null;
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
      await purge(canonical);
    }
  };
}

// src/host/mcp/resolve.ts
function resolveMcpEnablement(input) {
  const override = input.paused ? "default" : input.override ?? "default";
  const globalEnabled = input.record.enabled;
  const effectiveEnabled = override === "enabled" ? true : override === "disabled" ? false : globalEnabled;
  return { override, effectiveEnabled, globalEnabled, reason: null, paused: input.paused };
}
function runtimeStateOf(status) {
  if (typeof status !== "object" || status === null) return "unknown";
  const state = status.state;
  switch (state) {
    case "connected":
      return "connected";
    case "connecting":
      return "connecting";
    case "reconnecting":
      return "reconnecting";
    case "failed":
      return "failed";
    case "closed":
    case "disabled":
      return "disabled";
    case "waiting-credentials":
    case "waiting-authorization":
      return "waiting";
    default:
      return "unknown";
  }
}
function emptyRuntime(state = "disabled") {
  return { state, toolCount: 0, lastError: null, tools: [] };
}
function runtimeInfoOf(status, tools) {
  const state = runtimeStateOf(status);
  const toolCount = typeof status?.toolCount === "number" ? status.toolCount : tools.length;
  const lastError = typeof status?.lastError === "string" ? status.lastError : null;
  return { state, toolCount, lastError, tools: [...tools] };
}
function mcpDisabledReasonOf(resolved, runtime, available) {
  if (!available) return "unsupported";
  if (resolved.paused) return "paused";
  if (resolved.effectiveEnabled && runtime.state === "failed") return "failed";
  return null;
}
function decorateMcpRow(record, resolved, runtime, available, source = "own") {
  return {
    name: record.name,
    description: record.description,
    definition: record.definition,
    source,
    scope: record.scope,
    workspaceRoot: record.workspaceRoot,
    globalEnabled: resolved.globalEnabled,
    override: resolved.override,
    effectiveEnabled: resolved.effectiveEnabled,
    runtime,
    reason: mcpDisabledReasonOf(resolved, runtime, available),
    paused: resolved.paused
  };
}
function definitionsFor(globals, locals) {
  const merged = [...globals];
  const present = new Set(merged.map((record) => record.name));
  for (const record of locals) {
    if (present.has(record.name)) continue;
    merged.push(record);
  }
  return merged;
}
var MCP_SCOPE_LABELS = {
  global: { zh: "\u5168\u5C40 MCP", en: "Global MCP" },
  workspace: { zh: "\u5F53\u524D\u5DE5\u4F5C\u533A MCP", en: "Workspace MCP" }
};

// src/host/mcp/catalog.ts
function belongsTo(record, scope) {
  if (record.scope !== "workspace") return true;
  return record.workspaceRoot === scope;
}
function statsOf(groups) {
  let total = 0;
  let enabled = 0;
  for (const group of groups) {
    for (const row of group.servers) {
      total += 1;
      if (row.effectiveEnabled) enabled += 1;
    }
  }
  return { total, enabled, disabled: total - enabled };
}
function rowsByScope(rows) {
  const global = [];
  const workspace = [];
  for (const row of rows) {
    if (row.scope === "workspace") workspace.push(row);
    else global.push(row);
  }
  return { global, workspace };
}
function createMcpCatalog(deps) {
  const build = async (workspaceRoot) => {
    const warnings = [];
    if (deps.enabled !== void 0 && !deps.enabled()) {
      return {
        available: false,
        workspace: workspaceRoot,
        workspaces: await deps.workspaces(workspaceRoot),
        stats: { total: 0, enabled: 0, disabled: 0 },
        groups: [],
        warnings: ["the MCP module is disabled in settings"],
        restorable: null
      };
    }
    const scope = await canonicalWorkspaceRoot(workspaceRoot);
    const paused = deps.paused(scope);
    const records = definitionsFor(deps.store.globals(), deps.store.forWorkspace(scope));
    const available = deps.runtime.available();
    const rows = [];
    const names = new Set(records.map((record) => record.name));
    for (const record of records) {
      if (!belongsTo(record, scope)) continue;
      const override = paused ? void 0 : deps.overrides.get(scope, mcpOverrideKey(record.name));
      const resolved = resolveMcpEnablement({ record, override, paused });
      rows.push(decorateMcpRow(record, resolved, deps.runtime.info(record.name), available));
    }
    let profile = [];
    try {
      profile = deps.profile?.() ?? [];
    } catch (error) {
      warnings.push(`cannot read profile MCP configuration: ${error instanceof Error ? error.message : String(error)}`);
    }
    for (const entry of profile) {
      if (names.has(entry.record.name)) continue;
      const resolved = resolveMcpEnablement({
        record: entry.record,
        override: void 0,
        // Pausing only covers this plugin's workspace configuration; an official
        // server keeps running and is reported as the official manager sees it.
        paused: false
      });
      rows.push(decorateMcpRow(entry.record, resolved, entry.runtime, true, "profile"));
    }
    if (!available) {
      warnings.push("this composition cannot mount MCP servers, so nothing here can run");
    }
    const failed = rows.filter((row) => row.reason === "failed");
    if (failed.length > 0) {
      warnings.push(`${failed.length} server(s) failed to start; open the row for the reason`);
    }
    const buckets = rowsByScope(rows);
    const groups = [];
    for (const bucket of ["global", "workspace"]) {
      const servers = buckets[bucket];
      if (servers.length === 0) continue;
      groups.push({ scope: bucket, label: MCP_SCOPE_LABELS[bucket], servers });
    }
    return {
      available,
      workspace: workspaceRoot,
      workspaces: await deps.workspaces(workspaceRoot),
      stats: statsOf(groups),
      groups,
      warnings,
      restorable: deps.restorable(scope)
    };
  };
  const find = async (workspaceRoot, name2) => {
    const payload = await build(workspaceRoot);
    for (const group of payload.groups) {
      for (const row of group.servers) {
        if (row.name === name2) return row;
      }
    }
    return void 0;
  };
  return { build, find };
}

// src/host/mcp/routes.ts
import path7 from "node:path";

// src/host/routes/http.ts
function isIPv4Loopback(value) {
  const parts = value.split(".");
  return parts.length === 4 && parts[0] === "127" && parts.every((part) => /^\d{1,3}$/.test(part) && Number(part) <= 255);
}
function isLoopbackAddress(address) {
  if (address === void 0) return false;
  const normalized = address.toLowerCase();
  if (normalized === "::1") return true;
  if (normalized.startsWith("::ffff:")) return isIPv4Loopback(normalized.slice(7));
  return isIPv4Loopback(normalized);
}
function isLoopbackHostname(hostname) {
  return hostname === "localhost" || hostname === "[::1]" || isIPv4Loopback(hostname);
}
function hasJsonContentType(request) {
  const header = request.headers["content-type"];
  if (typeof header !== "string") return false;
  const mediaType = header.split(";", 1)[0]?.trim().toLowerCase() ?? "";
  return mediaType === "application/json" || mediaType.endsWith("+json");
}
function isLoopbackRequest(request) {
  if (!isLoopbackAddress(request.socket?.remoteAddress)) return false;
  if (request.headers["cf-connecting-ip"] !== void 0) return false;
  if (request.headers["x-forwarded-for"] !== void 0) return false;
  const host = request.headers.host;
  if (typeof host !== "string") return false;
  let hostUrl;
  try {
    hostUrl = new URL(`http://${host}`);
  } catch {
    return false;
  }
  if (!isLoopbackHostname(hostUrl.hostname)) return false;
  if (request.headers["sec-fetch-site"] === "cross-site") return false;
  const origin = request.headers.origin;
  if (origin !== void 0) {
    try {
      const originUrl = new URL(origin);
      if (originUrl.protocol !== "http:" && originUrl.protocol !== "https:") return false;
      if (originUrl.host !== hostUrl.host) return false;
    } catch {
      return false;
    }
  }
  const method = (request.method ?? "GET").toUpperCase();
  if (method !== "GET" && method !== "HEAD") {
    if (!hasJsonContentType(request)) return false;
  }
  return true;
}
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
function messageOf3(error) {
  return error instanceof Error ? error.message : String(error);
}

// src/host/mcp/store.ts
import { readFile as readFile3, stat as stat5 } from "node:fs/promises";
function messageOf4(error) {
  return error instanceof Error ? error.message : String(error);
}
function isMissing3(error) {
  return typeof error === "object" && error !== null && error.code === "ENOENT";
}
function text(value) {
  return typeof value === "string" ? value.trim() : "";
}
function oneLine2(value) {
  if (typeof value !== "string") return "";
  return value.replace(/\s+/g, " ").trim().slice(0, MCP_DESCRIPTION_MAX);
}
function keyValueOf(raw) {
  if (typeof raw !== "object" || raw === null) return void 0;
  const record = raw;
  const key = text(record["key"]);
  if (key === "") return void 0;
  const secret = record["secret"] === true;
  return {
    key,
    value: secret ? "" : typeof record["value"] === "string" ? record["value"] : "",
    ...secret ? { secret: true } : {}
  };
}
function keyValuesOf(raw) {
  if (!Array.isArray(raw)) return [];
  const rows = [];
  const seen = /* @__PURE__ */ new Set();
  for (const entry of raw) {
    const row = keyValueOf(entry);
    if (row === void 0) continue;
    if (seen.has(row.key)) continue;
    seen.add(row.key);
    rows.push(row);
  }
  return rows;
}
function argsOf(raw) {
  if (!Array.isArray(raw)) return [];
  const args = [];
  for (const entry of raw) {
    if (typeof entry !== "string") continue;
    const value = entry.trim();
    if (value !== "") args.push(value);
  }
  return args;
}
function isTransport(value) {
  return value === "stdio" || value === "streamable-http";
}
function isAuthMode(value) {
  return value === "none" || value === "token" || value === "oauth";
}
function isToolLoading(value) {
  return value === "eager" || value === "on-demand";
}
function normalizeDefinition(raw) {
  if (typeof raw !== "object" || raw === null) return null;
  const record = raw;
  if (!isTransport(record["transport"])) return null;
  const toolLoading = isToolLoading(record["toolLoading"]) ? record["toolLoading"] : void 0;
  if (record["transport"] === "stdio") {
    const command = text(record["command"]);
    if (command === "") return null;
    const cwd = text(record["cwd"]);
    return {
      transport: "stdio",
      command,
      args: argsOf(record["args"]),
      env: keyValuesOf(record["env"]),
      cwd,
      ...toolLoading !== void 0 ? { toolLoading } : {}
    };
  }
  const url = text(record["url"]);
  if (url === "") return null;
  if (!/^https?:\/\//i.test(url)) return null;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
  } catch {
    return null;
  }
  const auth = isAuthMode(record["auth"]) ? record["auth"] : "none";
  const tokenRef = text(record["tokenRef"]);
  if (auth === "token" && tokenRef === "") return null;
  const clientId = text(record["clientId"]);
  const scope = text(record["scope"]);
  return {
    transport: "streamable-http",
    url,
    headers: keyValuesOf(record["headers"]),
    auth,
    ...auth === "token" && tokenRef !== "" ? { tokenRef } : {},
    ...auth === "oauth" && clientId !== "" ? { clientId } : {},
    ...auth === "oauth" && scope !== "" ? { scope } : {},
    ...toolLoading !== void 0 ? { toolLoading } : {}
  };
}
function parseDocument2(raw) {
  if (typeof raw !== "object" || raw === null) return [];
  const document = raw;
  const records = [];
  const seen = /* @__PURE__ */ new Set();
  for (const entry of Array.isArray(document.servers) ? document.servers : []) {
    if (typeof entry !== "object" || entry === null) continue;
    const record = entry;
    const name2 = text(record["name"]);
    if (!isMcpName(name2)) continue;
    if (seen.has(name2)) continue;
    const definition = normalizeDefinition(record["definition"]);
    if (definition === null) continue;
    const scope = record["scope"] === "workspace" ? "workspace" : "global";
    const workspaceRoot = text(record["workspaceRoot"]);
    if (scope === "workspace" && workspaceRoot === "") continue;
    seen.add(name2);
    const createdAt = typeof record["createdAt"] === "number" && Number.isFinite(record["createdAt"]) ? record["createdAt"] : 0;
    const updatedAt = typeof record["updatedAt"] === "number" && Number.isFinite(record["updatedAt"]) ? record["updatedAt"] : createdAt;
    records.push({
      name: name2,
      definition,
      description: oneLine2(record["description"]),
      scope,
      workspaceRoot: scope === "workspace" ? workspaceRoot : null,
      enabled: record["enabled"] !== false,
      createdAt,
      updatedAt
    });
  }
  return records;
}
var McpStore = class {
  filePath;
  records = /* @__PURE__ */ new Map();
  /** Canonical spellings, so a lookup never has to resolve a path twice. */
  workspaceKeys = /* @__PURE__ */ new Map();
  loaded = false;
  lastError = null;
  /** Serializes writes so two edits cannot interleave. */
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
  /**
   * Read the durable document into memory. Idempotent.
   *
   * The read runs inside the same serialized chain as writes, and the in-memory
   * view is only cleared once the document has actually been parsed. A purge
   * racing startup therefore cannot see a half-loaded map and flush it back to
   * disk; it waits its turn behind the load.
   */
  async load() {
    if (this.loaded) return;
    this.loaded = true;
    const filePath = this.filePath;
    if (filePath === null) return;
    await this.runQueued(async () => {
      let text_;
      try {
        const info = await stat5(filePath);
        if (info.size > MCP_FILE_MAX) {
          this.lastError = `mcp file is too large (${info.size} bytes)`;
          return;
        }
        text_ = await readFile3(filePath, "utf8");
      } catch (error) {
        if (isMissing3(error)) return;
        this.lastError = messageOf4(error);
        return;
      }
      let parsed;
      try {
        parsed = JSON.parse(text_);
      } catch (error) {
        this.lastError = messageOf4(error);
        return;
      }
      const records = /* @__PURE__ */ new Map();
      const keys = /* @__PURE__ */ new Map();
      for (const record of parseDocument2(parsed)) {
        const scopeRoot = record.workspaceRoot === null ? null : await canonicalWorkspaceRoot(record.workspaceRoot);
        records.set(record.name, scopeRoot === record.workspaceRoot ? record : { ...record, workspaceRoot: scopeRoot });
        if (scopeRoot !== null) keys.set(normalizeWorkspaceRoot(record.workspaceRoot ?? ""), scopeRoot);
      }
      this.records = records;
      this.workspaceKeys = keys;
    });
  }
  /** Every definition, in insertion order. */
  all() {
    return [...this.records.values()];
  }
  /** One definition by name. */
  get(name2) {
    return this.records.get(name2);
  }
  /** Whether a name is already taken. */
  has(name2) {
    return this.records.has(name2);
  }
  /** The definitions that belong to one workspace, canonicalized. */
  forWorkspace(workspaceRoot) {
    const wanted = this.canonicalOf(workspaceRoot);
    const result = [];
    for (const record of this.records.values()) {
      if (record.workspaceRoot === null) continue;
      if (canonicalWorkspaceRootSync(record.workspaceRoot) !== wanted) continue;
      result.push(record);
    }
    return result;
  }
  /** The global definitions. */
  globals() {
    const result = [];
    for (const record of this.records.values()) {
      if (record.scope !== "global") continue;
      result.push(record);
    }
    return result;
  }
  /**
   * The canonical key for a workspace spelling.
   *
   * Falls back to the synchronous canonical (symlink-resolving) form when the
   * spelling has not been seen before, so a lookup through a junction or symlink
   * matches a definition stored under the canonical root.
   */
  canonicalOf(workspaceRoot) {
    const base = normalizeWorkspaceRoot(workspaceRoot);
    const known = this.workspaceKeys.get(base);
    if (known !== void 0) return known;
    const canonical = canonicalWorkspaceRootSync(workspaceRoot);
    this.workspaceKeys.set(base, canonical);
    return canonical;
  }
  /** Every recorded name except one, for the uniqueness check. */
  namesOtherThan(original) {
    return [...this.records.keys()].filter((name2) => name2 !== original);
  }
  /**
   * Create or replace one definition.
   *
   * A rename is expressed with `original`: the old record is dropped in the same
   * write, so a name can never be duplicated by a half-finished edit.
   *
   * @param request - the definition to store.
   * @returns the stored record, or the reason it was refused.
   */
  async save(request) {
    let outcome = { ok: false, error: "save did not run" };
    await this.runQueued(async () => {
      const name2 = request.name.trim();
      if (!isMcpName(name2)) return;
      if (name2.length > MCP_NAME_MAX) return;
      const definition = normalizeDefinition(request.definition);
      if (definition === null) return;
      const original = typeof request.original === "string" ? request.original.trim() : "";
      if (this.namesOtherThan(original).some((taken) => taken.toLowerCase() === name2.toLowerCase())) {
        outcome = { ok: false, error: `an MCP server named '${name2}' already exists` };
        return;
      }
      let workspaceRoot = null;
      if (request.scope === "workspace") {
        const raw = request.workspaceRoot ?? "";
        if (raw === "") {
          outcome = { ok: false, error: "a workspace-scoped server needs a workspace" };
          return;
        }
        workspaceRoot = await canonicalWorkspaceRoot(raw);
        this.workspaceKeys.set(normalizeWorkspaceRoot(raw), workspaceRoot);
      }
      const previous = original === "" ? void 0 : this.records.get(original);
      const now = Date.now();
      const record = {
        name: name2,
        definition,
        description: oneLine2(request.description),
        scope: request.scope,
        workspaceRoot,
        // Editing keeps the switch the user last set; a new definition defaults on,
        // which is what "I just added this, please use it" means.
        enabled: previous?.enabled ?? request.enabled !== false,
        createdAt: previous?.createdAt !== void 0 && previous.createdAt > 0 ? previous.createdAt : now,
        updatedAt: now
      };
      if (previous !== void 0) this.records.delete(original);
      this.records.set(name2, record);
      await this.flush();
      outcome = { ok: true, record };
    });
    return outcome;
  }
  /**
   * Remove one definition.
   *
   * @param name - the server to forget.
   * @returns whether a record was removed.
   */
  async remove(name2) {
    let removed = false;
    await this.runQueued(async () => {
      if (!this.records.delete(name2)) return;
      removed = true;
      await this.flush();
    });
    return removed;
  }
  /**
   * Set the global layer of one definition.
   *
   * @param name - the server to switch.
   * @param enabled - whether the definition is mounted at all.
   * @returns whether a record was changed.
   */
  async setEnabled(name2, enabled) {
    let changed = false;
    await this.runQueued(async () => {
      const record = this.records.get(name2);
      if (record === void 0 || record.enabled === enabled) return;
      this.records.set(name2, { ...record, enabled, updatedAt: Date.now() });
      changed = true;
      await this.flush();
    });
    return changed;
  }
  /**
   * Drop every definition that belonged to one workspace.
   *
   * This is what the lifecycle calls when a retained configuration is purged, so a
   * removed workspace leaves nothing behind.
   *
   * @param workspaceRoot - the workspace to forget.
   * @returns how many definitions were removed.
   */
  async deleteWorkspace(workspaceRoot) {
    let removed = 0;
    await this.runQueued(async () => {
      const wanted = this.canonicalOf(workspaceRoot);
      for (const [name2, record] of [...this.records]) {
        if (record.workspaceRoot === null) continue;
        if (canonicalWorkspaceRootSync(record.workspaceRoot) !== wanted) continue;
        this.records.delete(name2);
        removed += 1;
      }
      if (removed > 0) await this.flush();
    });
    return removed;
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
  /** Write the current view to disk atomically. */
  async flush() {
    if (this.filePath === null) return;
    const document = {
      version: MCP_FORMAT_VERSION,
      servers: [...this.records.values()].map((record) => ({
        name: record.name,
        definition: record.definition,
        ...record.description !== "" ? { description: record.description } : {},
        scope: record.scope,
        ...record.workspaceRoot !== null ? { workspaceRoot: record.workspaceRoot } : {},
        enabled: record.enabled,
        createdAt: record.createdAt,
        updatedAt: record.updatedAt
      }))
    };
    await writeDocumentAtomic(this.filePath, `${JSON.stringify(document, null, 2)}
`);
  }
};

// src/host/mcp/routes.ts
function asWorkspace(raw) {
  if (typeof raw !== "string" || raw.trim() === "") return void 0;
  const value = raw.trim();
  if (!path7.isAbsolute(value)) return void 0;
  return path7.resolve(value);
}
async function resolveWorkspace(deps, raw) {
  const explicit = asWorkspace(raw);
  if (explicit !== void 0) return explicit;
  return deps.defaultWorkspace();
}
function scopeOf(raw) {
  if (raw === "global" || raw === "workspace") return raw;
  throw new RouteError(400, "scope must be 'global' or 'workspace'");
}
async function migrateOverrideKey(overrides, from, to) {
  const fromKey = mcpOverrideKey(from);
  const toKey = mcpOverrideKey(to);
  const roots = /* @__PURE__ */ new Set();
  for (const record of overrides.all()) {
    if (record.name === fromKey) roots.add(record.workspaceRoot);
  }
  for (const root of roots) await overrides.renameKey(root, fromKey, toKey);
}
function createMcpRoutes(deps) {
  const wrap = (handler) => async (request, response) => {
    if (!isLoopbackRequest(request)) {
      writeJson(response, 403, { error: "forbidden: this route only accepts local same-origin requests" });
      return;
    }
    if (deps.enabled !== void 0 && !deps.enabled()) {
      writeJson(response, 403, { error: "the MCP module is disabled in settings" });
      return;
    }
    try {
      await handler(request, response, new URL(request.url ?? "/", "http://localhost"));
    } catch (error) {
      if (error instanceof RouteError) {
        writeJson(response, error.status, { error: error.message });
        return;
      }
      deps.warn(error);
      writeJson(response, 500, { error: error instanceof Error ? error.message : String(error) });
    }
  };
  const settle = async () => {
    deps.invalidate();
    try {
      await deps.runtime.reconcile();
    } catch (error) {
      deps.warn(`mcp: reconcile failed: ${error instanceof Error ? error.message : String(error)}`);
    }
  };
  const list = wrap(async (_request, response, url) => {
    await deps.storeReady;
    await deps.lifecycle.run();
    const workspace = await resolveWorkspace(deps, queryParam(url.searchParams, "workspace"));
    await deps.runtime.reconcile();
    writeJson(response, 200, await deps.catalog.build(workspace));
  });
  const save = wrap(async (request, response) => {
    const body = await readJsonBody(request, MCP_BODY_MAX);
    if (body === null) throw new RouteError(400, "invalid JSON body");
    const name2 = typeof body["name"] === "string" ? body["name"].trim() : "";
    if (!isMcpName(name2)) {
      throw new RouteError(400, `name must match [A-Za-z0-9_-] and be at most ${MCP_NAME_MAX} characters`);
    }
    const scope = scopeOf(body["scope"]);
    const definition = normalizeDefinition(body["definition"]);
    if (definition === null) throw new RouteError(400, "the definition is incomplete for its transport");
    const workspace = scope === "workspace" ? await resolveWorkspace(deps, body["workspace"]) : void 0;
    if (scope === "workspace" && workspace !== void 0) {
      const canonical = await canonicalWorkspaceRoot(workspace);
      if (deps.lifecycle.isPaused(canonical)) {
        throw new RouteError(409, "this workspace has a retired configuration; restore or discard it first");
      }
    }
    await deps.storeReady;
    const originalRaw = typeof body["original"] === "string" ? body["original"].trim() : "";
    const original = originalRaw === "" ? void 0 : originalRaw;
    const result = await deps.store.save({
      ...original !== void 0 ? { original } : {},
      name: name2,
      description: typeof body["description"] === "string" ? body["description"] : "",
      definition,
      scope,
      ...workspace !== void 0 ? { workspaceRoot: workspace } : {}
    });
    if (!result.ok) throw new RouteError(409, result.error);
    await deps.lifecycle.run();
    if (original !== void 0 && original !== name2) {
      await migrateOverrideKey(deps.overrides, original, name2);
    }
    if (original !== void 0 && original !== name2) {
      await deps.runtime.restart(original);
    }
    await deps.runtime.restart(name2);
    await settle();
    writeJson(response, 200, { name: result.record.name });
  });
  const remove = wrap(async (request, response) => {
    const body = await readJsonBody(request, MCP_BODY_MAX);
    if (body === null) throw new RouteError(400, "invalid JSON body");
    const name2 = typeof body["name"] === "string" ? body["name"].trim() : "";
    if (!isMcpName(name2)) throw new RouteError(400, "name must be a legal server name");
    await deps.storeReady;
    if (!deps.store.has(name2)) throw new RouteError(404, "no such MCP server");
    const record = deps.store.get(name2);
    const rootsWithOverride = /* @__PURE__ */ new Set();
    for (const override of deps.overrides.all()) {
      if (override.name === mcpOverrideKey(name2)) rootsWithOverride.add(override.workspaceRoot);
    }
    if (record !== void 0 && record.workspaceRoot !== null) rootsWithOverride.add(record.workspaceRoot);
    for (const root of rootsWithOverride) {
      await deps.overrides.removeRecord(root, mcpOverrideKey(name2));
    }
    await deps.store.remove(name2);
    await deps.runtime.reconcile();
    await settle();
    writeJson(response, 200, { ok: true, name: name2 });
  });
  const setGlobal = wrap(async (request, response) => {
    const body = await readJsonBody(request, JSON_BODY_MAX);
    if (body === null) throw new RouteError(400, "invalid JSON body");
    const name2 = typeof body["name"] === "string" ? body["name"].trim() : "";
    if (!isMcpName(name2)) throw new RouteError(400, "name must be a legal server name");
    const enabled = body["enabled"];
    if (typeof enabled !== "boolean") throw new RouteError(400, "expected { name, enabled }");
    await deps.storeReady;
    const record = deps.store.get(name2);
    if (record === void 0) throw new RouteError(404, "no such MCP server");
    const workspace = await resolveWorkspace(deps, body["workspace"]);
    const scope = await canonicalWorkspaceRoot(workspace);
    if (deps.lifecycle.isPaused(scope)) {
      throw new RouteError(409, "this workspace has a retired configuration; restore or discard it first");
    }
    if (record.scope === "workspace" && record.workspaceRoot !== null && canonicalWorkspaceRootSync(record.workspaceRoot) !== scope) {
      throw new RouteError(400, "this server belongs to another workspace");
    }
    await deps.overrides.set(scope, mcpOverrideKey(name2), "default");
    await deps.store.setEnabled(name2, enabled);
    await settle();
    writeJson(response, 200, { ok: true, name: name2, enabled, workspace });
  });
  const setOverride = wrap(async (request, response) => {
    const body = await readJsonBody(request, JSON_BODY_MAX);
    if (body === null) throw new RouteError(400, "invalid JSON body");
    const name2 = typeof body["name"] === "string" ? body["name"].trim() : "";
    if (!isMcpName(name2)) throw new RouteError(400, "name must be a legal server name");
    const override = body["override"];
    if (override !== "enabled" && override !== "disabled" && override !== "default") {
      throw new RouteError(400, "expected override: 'enabled' | 'disabled' | 'default'");
    }
    await deps.storeReady;
    const record = deps.store.get(name2);
    if (record === void 0) throw new RouteError(404, "no such MCP server");
    const workspace = await resolveWorkspace(deps, body["workspace"]);
    const scope = await canonicalWorkspaceRoot(workspace);
    if (deps.lifecycle.isPaused(scope)) {
      throw new RouteError(409, "this workspace has a retired configuration; restore or discard it first");
    }
    if (record.scope === "workspace" && record.workspaceRoot !== scope && override !== "default") {
      throw new RouteError(400, "this server belongs to another workspace");
    }
    await deps.overrides.set(scope, mcpOverrideKey(name2), override);
    await settle();
    writeJson(response, 200, { ok: true, name: name2, override, workspace });
  });
  const probe = wrap(async (request, response) => {
    const body = await readJsonBody(request, MCP_BODY_MAX);
    if (body === null) throw new RouteError(400, "invalid JSON body");
    const name2 = typeof body["name"] === "string" ? body["name"].trim() : "";
    if (!isMcpName(name2)) throw new RouteError(400, "name must be a legal server name");
    const definition = normalizeDefinition(body["definition"]);
    if (definition === null) throw new RouteError(400, "the definition is incomplete for its transport");
    writeJson(response, 200, await deps.runtime.probe(name2, definition));
  });
  const reconnect = wrap(async (request, response) => {
    const body = await readJsonBody(request, JSON_BODY_MAX);
    if (body === null) throw new RouteError(400, "invalid JSON body");
    const name2 = typeof body["name"] === "string" ? body["name"].trim() : "";
    if (!isMcpName(name2)) throw new RouteError(400, "name must be a legal server name");
    await deps.storeReady;
    if (!deps.store.has(name2)) throw new RouteError(404, "no such MCP server");
    await deps.runtime.restart(name2);
    await settle();
    writeJson(response, 200, { ok: true, name: name2 });
  });
  const table = [
    { path: ROUTES.mcpList, handler: list },
    { path: ROUTES.mcpSave, handler: save },
    { path: ROUTES.mcpDelete, handler: remove },
    { path: ROUTES.mcpSetGlobal, handler: setGlobal },
    { path: ROUTES.mcpSetOverride, handler: setOverride },
    { path: ROUTES.mcpProbe, handler: probe },
    { path: ROUTES.mcpReconnect, handler: reconnect }
  ];
  return table.map((route) => ({
    kind: "exact",
    path: route.path,
    auth: "anonymous",
    handler: route.handler
  }));
}

// src/host/mcp/runtime.ts
function messageOf5(error) {
  return error instanceof Error ? error.message : String(error);
}
function noop() {
}
function sameSet(a, b) {
  if (a.size !== b.size) return false;
  for (const name2 of a) if (!b.has(name2)) return false;
  return true;
}
function valueOf(row) {
  if (row.secret === true) return `\${credential:${credentialRefOf(row.key)}}`;
  return row.value;
}
function mapOf(rows) {
  const result = {};
  for (const row of rows ?? []) {
    if (row.key === "") continue;
    result[row.key] = valueOf(row);
  }
  return result;
}
function configOf(name2, definition) {
  const common = {
    serverName: name2,
    toolLoading: definition.toolLoading ?? "eager",
    // A managed server that fails to start must not take down the composition:
    // it reports `failed` and the panel shows why.
    failOnStartupError: false,
    // The harness expands `${credential:REF}` only when this is on. A secret row
    // and a token reference are template tokens by construction, so without this
    // the raw placeholder would be sent to the server instead of the resolved
    // credential. The official manager sets it for the same reason.
    expandTemplates: true
  };
  if (definition.transport === "stdio") {
    return {
      ...common,
      transport: "stdio",
      command: definition.command ?? "",
      args: [...definition.args ?? []],
      env: mapOf(definition.env),
      ...typeof definition.cwd === "string" && definition.cwd !== "" ? { cwd: definition.cwd } : {}
    };
  }
  const headers = mapOf(definition.headers);
  if (definition.auth === "token" && typeof definition.tokenRef === "string" && definition.tokenRef !== "") {
    headers["Authorization"] = `Bearer \${credential:${credentialRefOf(definition.tokenRef)}}`;
  }
  if (definition.auth === "oauth") {
    return {
      ...common,
      transport: "streamable-http",
      url: definition.url ?? "",
      headers,
      oauth: {
        credentialKey: `mcp-client/${name2}`,
        ...typeof definition.clientId === "string" && definition.clientId !== "" ? { clientId: definition.clientId } : {},
        ...typeof definition.scope === "string" && definition.scope !== "" ? { scope: definition.scope } : {}
      }
    };
  }
  return {
    ...common,
    transport: "streamable-http",
    url: definition.url ?? "",
    headers
  };
}
function createMcpRuntime(deps) {
  const mounted = /* @__PURE__ */ new Map();
  const statuses = /* @__PURE__ */ new Map();
  const failures = /* @__PURE__ */ new Map();
  const restrictions = /* @__PURE__ */ new Map();
  const toolNames = /* @__PURE__ */ new Map();
  let queue = Promise.resolve();
  let disposed = false;
  let guardInstalled = false;
  const available = () => deps.clientHost !== void 0;
  const namesOf = (name2) => {
    const collected = new Set(toolNames.get(name2) ?? []);
    try {
      const prefix = mcpToolPrefix(name2);
      for (const entry of deps.tools?.getAll() ?? []) {
        if (entry.name.startsWith(prefix)) collected.add(entry.name);
      }
    } catch {
    }
    return [...collected];
  };
  const info = (name2) => {
    const failure = failures.get(name2);
    if (failure !== void 0) {
      return { state: "failed", toolCount: 0, lastError: failure, tools: [] };
    }
    if (!mounted.has(name2)) return emptyRuntime("disabled");
    return runtimeInfoOf(statuses.get(name2), namesOf(name2));
  };
  const rememberTools = (name2) => {
    const prefix = mcpToolPrefix(name2);
    const collected = [];
    try {
      for (const entry of deps.tools?.getAll() ?? []) {
        if (entry.name.startsWith(prefix)) collected.push(entry.name);
      }
    } catch {
    }
    toolNames.set(name2, collected);
  };
  const unmount = async (name2) => {
    failures.delete(name2);
    const instance = mounted.get(name2);
    if (instance === void 0) return;
    mounted.delete(name2);
    statuses.delete(name2);
    toolNames.delete(name2);
    try {
      await instance.dispose();
    } catch (error) {
      deps.warn(`mcp: cannot dispose '${name2}': ${messageOf5(error)}`);
    }
  };
  const mountOne = async (record) => {
    const clientHost = deps.clientHost;
    if (clientHost === void 0) return;
    try {
      const config = clientHost.validate(configOf(record.name, record.definition), ["mcp", record.name]);
      const instance = clientHost.mount(config);
      mounted.set(record.name, instance);
      failures.delete(record.name);
      try {
        const handle = await instance.ready;
        statuses.set(record.name, readStatus(handle));
        rememberTools(record.name);
        if (typeof handle === "object" && handle !== null) {
          const onChange = handle.onChange;
          if (typeof onChange === "function") {
            ;
            onChange.call(handle, () => {
              statuses.set(record.name, readStatus(handle));
              rememberTools(record.name);
              deps.onStateChange?.();
            });
          }
        }
      } catch (error) {
        statuses.set(record.name, { state: "failed", reason: "load", lastError: messageOf5(error) });
      }
    } catch (error) {
      failures.set(record.name, messageOf5(error));
      deps.warn(`mcp: cannot mount '${record.name}': ${messageOf5(error)}`);
    }
  };
  const readStatus = (handle) => {
    if (typeof handle !== "object" || handle === null) return { state: "unknown" };
    const current = handle.current;
    if (typeof current !== "function") return { state: "unknown" };
    try {
      return current.call(handle);
    } catch {
      return { state: "unknown" };
    }
  };
  const mountSet = () => {
    const wanted = [];
    for (const record of deps.definitions()) {
      if (record.enabled || deps.forcedAnywhere(record)) wanted.push(record);
    }
    return wanted;
  };
  const deniedFor = (agent) => {
    const cwd = workspaceOf(agent);
    if (cwd === null) return [];
    if (deps.paused(cwd)) {
      const all = [];
      for (const [name2] of mounted) all.push(...namesOf(name2));
      return all;
    }
    const denied = [];
    for (const record of deps.definitions()) {
      if (!mounted.has(record.name)) continue;
      if (deps.visibleIn(record, cwd)) continue;
      denied.push(...namesOf(record.name));
    }
    return denied;
  };
  const workspaceOf = (agent) => {
    const headerCwd = agent.session?.header?.cwd;
    if (typeof headerCwd === "string" && headerCwd !== "") return headerCwd;
    let session = agent.session;
    if (session === void 0) {
      try {
        const live = deps.agents?.get(agent.id);
        if (live !== void 0) {
          const liveCwd = live.session?.header?.cwd;
          if (typeof liveCwd === "string" && liveCwd !== "") return liveCwd;
          session = live.session;
        }
      } catch {
      }
    }
    if (session === void 0) {
      try {
        for (const candidate of deps.sessions?.list() ?? []) {
          if (candidate.id !== agent.id) continue;
          const cwd = candidate.header?.cwd;
          if (typeof cwd === "string" && cwd !== "") return cwd;
        }
      } catch {
      }
    }
    try {
      const resolved = deps.workingDirectory?.get(session);
      if (typeof resolved === "string" && resolved !== "") return resolved;
    } catch {
    }
    return null;
  };
  const syncAgent = (agent) => {
    const tools = agent.ctx?.tools;
    const deny = deniedFor(agent);
    const existing = restrictions.get(agent);
    const next = new Set(deny);
    if (existing !== void 0 && sameSet(existing.deny, next)) return;
    if (deny.length === 0) {
      if (existing !== void 0) {
        restrictions.delete(agent);
        try {
          existing.dispose();
        } catch {
        }
      }
      return;
    }
    if (existing !== void 0) {
      restrictions.delete(agent);
      try {
        existing.dispose();
      } catch {
      }
    }
    if (tools === void 0 || typeof tools.restrict !== "function") return;
    try {
      let dispose = noop;
      restrictions.set(agent, { deny: next, dispose: () => dispose() });
      dispose = tools.restrict({ deny });
      restrictions.set(agent, { deny: next, dispose });
    } catch (error) {
      restrictions.delete(agent);
      deps.warn(`mcp: cannot restrict an agent: ${messageOf5(error)}`);
    }
  };
  const installGuard = () => {
    if (guardInstalled) return;
    const tools = deps.tools;
    if (tools === void 0 || typeof tools.guard !== "function") return;
    try {
      tools.guard((exec) => {
        const agent = exec.agent;
        if (agent === void 0) return void 0;
        const name2 = serverOf(exec.name);
        if (name2 === null) return void 0;
        const record = deps.definitions().find((entry) => entry.name === name2);
        if (record === void 0) return void 0;
        const cwd = workspaceOf({ id: agent.id });
        if (cwd === null) {
          return void 0;
        }
        if (deps.paused(cwd)) {
          return `MCP server '${name2}' cannot run here: this workspace's configuration is waiting for a restore decision.`;
        }
        if (deps.visibleIn(record, cwd)) return void 0;
        return `MCP server '${name2}' is not enabled in this workspace.`;
      });
      guardInstalled = true;
    } catch (error) {
      deps.warn(`mcp: cannot install the execution guard: ${messageOf5(error)}`);
    }
  };
  const serverOf = (toolName) => {
    for (const record of deps.definitions()) {
      if (toolName.startsWith(mcpToolPrefix(record.name))) return record.name;
    }
    return null;
  };
  const reconcileOnce = async () => {
    if (disposed) return;
    installGuard();
    const wanted = mountSet();
    const wantedNames = new Set(wanted.map((record) => record.name));
    for (const name2 of [...mounted.keys()]) {
      if (wantedNames.has(name2)) continue;
      await unmount(name2);
    }
    for (const record of wanted) {
      const existing = mounted.get(record.name);
      if (existing !== void 0) {
        continue;
      }
      await mountOne(record);
    }
    refreshVisibility();
  };
  const refreshVisibility = () => {
    let live = [];
    try {
      live = deps.agents?.list() ?? [];
    } catch (error) {
      deps.warn(`mcp: cannot list agents: ${messageOf5(error)}`);
    }
    const current = new Set(live);
    for (const agent of [...restrictions.keys()]) {
      if (current.has(agent)) continue;
      const installed = restrictions.get(agent);
      restrictions.delete(agent);
      if (installed === void 0) continue;
      try {
        installed.dispose();
      } catch {
      }
    }
    for (const agent of [...live]) syncAgent(agent);
  };
  const runQueued = async (task) => {
    const next = queue.then(task, task);
    queue = next.then(
      () => void 0,
      () => void 0
    );
    await next;
  };
  const restartNow = async (name2) => {
    if (disposed) return;
    installGuard();
    await unmount(name2);
    const record = deps.definitions().find((entry) => entry.name === name2);
    if (record === void 0 || !mountSet().some((entry) => entry.name === name2)) {
      refreshVisibility();
      return;
    }
    await mountOne(record);
    refreshVisibility();
  };
  return {
    available,
    info,
    async reconcile() {
      await runQueued(reconcileOnce);
    },
    async restart(name2) {
      await runQueued(() => restartNow(name2));
    },
    async probe(name2, definition) {
      const clientHost = deps.clientHost;
      if (clientHost === void 0) {
        return {
          ok: false,
          stage: "validate",
          message: "this composition cannot mount MCP servers",
          durationMs: 0,
          toolNames: [],
          truncated: false,
          serverInfo: null
        };
      }
      const startedAt = Date.now();
      let config;
      try {
        config = clientHost.validate(configOf(name2, definition), ["mcp", name2]);
      } catch (error) {
        return {
          ok: false,
          stage: "validate",
          message: messageOf5(error),
          durationMs: Date.now() - startedAt,
          toolNames: [],
          truncated: false,
          serverInfo: null
        };
      }
      try {
        const result = await clientHost.probe(config, {
          timeoutMs: MCP_PROBE_LIMITS.timeoutMs,
          maxPages: MCP_PROBE_LIMITS.maxPages,
          maxToolNames: MCP_PROBE_LIMITS.maxToolNames
        });
        const ok = result["ok"] === true;
        const serverInfoRaw = result["serverInfo"];
        return {
          ok,
          stage: ok ? null : result["stage"] ?? "connect",
          message: typeof result["message"] === "string" ? result["message"] : ok ? "" : "probe failed",
          durationMs: typeof result["durationMs"] === "number" ? result["durationMs"] : Date.now() - startedAt,
          toolNames: Array.isArray(result["toolNames"]) ? result["toolNames"] : [],
          truncated: result["truncated"] === true,
          serverInfo: typeof serverInfoRaw === "object" && serverInfoRaw !== null ? {
            name: String(serverInfoRaw["name"] ?? ""),
            version: String(serverInfoRaw["version"] ?? "")
          } : null
        };
      } catch (error) {
        return {
          ok: false,
          stage: "connect",
          message: messageOf5(error),
          durationMs: Date.now() - startedAt,
          toolNames: [],
          truncated: false,
          serverInfo: null
        };
      }
    },
    refreshVisibility,
    dispose() {
      disposed = true;
      for (const [agent, installed] of restrictions) {
        restrictions.delete(agent);
        try {
          installed.dispose();
        } catch {
        }
      }
      for (const instance of mounted.values()) {
        try {
          void instance.dispose();
        } catch {
        }
      }
      mounted.clear();
      statuses.clear();
      toolNames.clear();
    }
  };
}
function visibleOf(record, workspaceRoot, override, paused) {
  if (record.scope === "workspace") {
    if (record.workspaceRoot === null) return false;
    if (canonicalWorkspaceRootSync(record.workspaceRoot) !== canonicalWorkspaceRootSync(workspaceRoot)) return false;
  }
  if (paused) return false;
  if (override === "disabled") return false;
  if (override === "enabled") return true;
  return record.enabled;
}

// src/host/mcp/profile.ts
var SERVER_ROW = "@deepseek-ai/dsh-mcp-manager/server";
var MANAGER_ROW = "@deepseek-ai/dsh-mcp-manager";
function messageOf6(error) {
  return error instanceof Error ? error.message : String(error);
}
function recordOf(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? value : void 0;
}
function optionsOf(entry) {
  const options = entry.options ?? {};
  let disabled = false;
  try {
    disabled = entry.disabled === true;
  } catch {
  }
  if (!disabled) disabled = options.disabled === true;
  return {
    id: typeof options.id === "string" ? options.id : entry.id,
    name: typeof options.name === "string" ? options.name : entry.name,
    config: recordOf(options.config ?? entry.config),
    disabled
  };
}
function keyValuesOf2(raw) {
  const map = recordOf(raw);
  if (map === void 0) return [];
  const rows = [];
  for (const [key, value] of Object.entries(map)) {
    if (typeof value !== "string") continue;
    if (/^\$\{credential:[A-Za-z_][A-Za-z0-9_]*\}$/.test(value)) {
      rows.push({ key, value: "", secret: true });
    } else {
      rows.push({ key, value });
    }
  }
  return rows;
}
function toolLoadingOf(raw) {
  return raw["toolLoading"] === "on-demand" ? "on-demand" : "eager";
}
function definitionOfProfile(raw) {
  const transport = raw["transport"];
  if (transport === "stdio") {
    const command = typeof raw["command"] === "string" ? raw["command"].trim() : "";
    if (command === "") return null;
    const args = Array.isArray(raw["args"]) ? raw["args"].filter((arg) => typeof arg === "string") : [];
    return {
      transport: "stdio",
      command,
      args,
      env: keyValuesOf2(raw["env"]),
      cwd: typeof raw["cwd"] === "string" ? raw["cwd"] : "",
      toolLoading: toolLoadingOf(raw)
    };
  }
  if (transport === "streamable-http") {
    const url = typeof raw["url"] === "string" ? raw["url"].trim() : "";
    if (url === "") return null;
    return {
      transport: "streamable-http",
      url,
      headers: keyValuesOf2(raw["headers"]),
      auth: "none",
      toolLoading: toolLoadingOf(raw)
    };
  }
  return null;
}
function lastErrorOf(status) {
  const record = recordOf(status);
  if (record === void 0) return null;
  if (typeof record["lastError"] === "string") return record["lastError"];
  const result = recordOf(record["result"]);
  if (result !== void 0 && typeof result["cleanupError"] === "string") return result["cleanupError"];
  return null;
}
function toolNamesOf(name2, tools) {
  const prefix = mcpToolPrefix(name2);
  try {
    const names = [];
    for (const tool of tools?.getAll() ?? []) {
      if (tool.name.startsWith(prefix)) names.push(tool.name);
    }
    return names;
  } catch {
    return [];
  }
}
function runtimeOf(name2, enabled, view, tools) {
  const status = view?.status;
  const state = status === void 0 ? enabled ? "unknown" : "disabled" : runtimeStateOf(status);
  const names = toolNamesOf(name2, tools);
  const count = typeof recordOf(status)?.["toolCount"] === "number" ? recordOf(status)?.["toolCount"] : names.length;
  return { state, toolCount: count, lastError: lastErrorOf(status), tools: names };
}
function entriesOf(deps) {
  const seen = /* @__PURE__ */ new Set();
  const rows = [];
  const push = (entry) => {
    if (entry === void 0 || typeof entry !== "object" || seen.has(entry)) return;
    seen.add(entry);
    rows.push(entry);
  };
  try {
    for (const row of deps.configEditor?.configuration() ?? []) push(row.entry);
  } catch (error) {
    deps.warn?.(`mcp: cannot read the profile configuration: ${messageOf6(error)}`);
  }
  try {
    for (const entry of deps.loader?.entries() ?? []) push(entry);
  } catch (error) {
    deps.warn?.(`mcp: cannot read loader entries: ${messageOf6(error)}`);
  }
  return rows;
}
function readProfileMcpRows(deps) {
  let views = [];
  try {
    views = deps.manager?.list() ?? [];
  } catch (error) {
    deps.warn?.(`mcp: cannot read the official MCP manager: ${messageOf6(error)}`);
  }
  const viewByName = /* @__PURE__ */ new Map();
  for (const view of views) {
    if (typeof view?.name === "string" && view.name !== "") viewByName.set(view.name, view);
  }
  const rows = /* @__PURE__ */ new Map();
  const add = (name2, definition, enabled) => {
    if (definition === null || name2 === "" || rows.has(name2)) return;
    const record = {
      name: name2,
      definition,
      description: "",
      scope: "global",
      workspaceRoot: null,
      enabled,
      createdAt: 0,
      updatedAt: 0
    };
    rows.set(name2, { record, runtime: runtimeOf(name2, enabled, viewByName.get(name2), deps.tools) });
  };
  for (const entry of entriesOf(deps)) {
    const options = optionsOf(entry);
    if (options.name === SERVER_ROW) {
      const config = options.config;
      if (config === void 0) continue;
      const serverName = typeof config["serverName"] === "string" ? config["serverName"].trim() : "";
      add(serverName, definitionOfProfile(config), !options.disabled);
      continue;
    }
    if (options.name === MANAGER_ROW) {
      const servers = recordOf(options.config?.["servers"]);
      if (servers === void 0) continue;
      for (const [name2, value] of Object.entries(servers)) {
        const config = recordOf(value);
        if (config === void 0) continue;
        add(name2, definitionOfProfile(config), !options.disabled && config["enabled"] !== false);
      }
    }
  }
  return [...rows.values()];
}

// src/host/agents/catalog.ts
import path10 from "node:path";
import { readFile as readFile5 } from "node:fs/promises";

// src/shared/agent-constants.ts
var AGENT_NAME_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
function isAgentName(value) {
  return typeof value === "string" && AGENT_NAME_RE.test(value);
}
var AGENT_FILE = "AGENT.md";
var AGENT_BODY_MAX = 64 * 1024;
var AGENTS_PROMPT_MAX_CHARS = 4e3;
var AGENT_ROUTING_DESCRIPTION_MAX = 160;
var DELEGATE_TOOL_NAME = "delegate_agent";
var AGENT_OVERRIDE_PREFIX = "agent:";
function agentOverrideKey(name2) {
  return `${AGENT_OVERRIDE_PREFIX}${name2}`;
}

// src/host/agents/merge.ts
function mergeAgentCards(rows) {
  const ordered = [...rows].sort((a, b) => {
    if (a.rank !== b.rank) return a.rank - b.rank;
    const aBundle = a.dir === null ? 0 : 1;
    const bBundle = b.dir === null ? 0 : 1;
    if (aBundle !== bBundle) return aBundle - bBundle;
    const byPath = a.path.localeCompare(b.path);
    return byPath === 0 ? a.name.localeCompare(b.name) : byPath;
  });
  const winner = /* @__PURE__ */ new Map();
  const cards = [];
  let shadowedCount = 0;
  const duplicateWarnings = [];
  for (const row of ordered) {
    const held = winner.get(row.name);
    if (held === void 0) {
      winner.set(row.name, row);
      cards.push(row);
      continue;
    }
    if (held.disabled && !row.disabled) {
      winner.set(row.name, row);
      const previous = cards.indexOf(held);
      if (previous !== -1) {
        cards[previous] = { ...held, shadowedBy: row.source };
        shadowedCount += 1;
      }
      cards.push(row);
      continue;
    }
    if (held.rank === row.rank) {
      duplicateWarnings.push(
        `Agent "${row.name}" is defined more than once in ${row.source}: ${held.path} wins over ${row.path}`
      );
    }
    cards.push({ ...row, shadowedBy: held.source });
    shadowedCount += 1;
  }
  const live = cards.filter((card) => card.shadowedBy === null);
  const liveNames = new Set(live.map((card) => card.name));
  const warnings = [...new Set(duplicateWarnings)];
  for (const card of live) {
    if (!card.team) continue;
    for (const member of card.members) {
      if (liveNames.has(member)) continue;
      warnings.push(`Team "${card.name}" names member "${member}", which no visible card defines`);
    }
  }
  cards.sort((a, b) => a.rank - b.rank || a.name.localeCompare(b.name));
  return { cards, warnings, shadowedCount };
}

// src/host/agents/scan.ts
import { readdir as readdir2, readFile as readFile4, stat as stat6 } from "node:fs/promises";
import path9 from "node:path";

// src/host/agents/parse-card.ts
import path8 from "node:path";
function oneLine3(value) {
  if (typeof value !== "string") return "";
  return value.replace(/\s+/g, " ").trim();
}
function stringList(value) {
  if (typeof value === "string") {
    return value.split(",").map((item) => item.trim()).filter((item) => item !== "");
  }
  if (typeof value === "number" || typeof value === "boolean") return [String(value)];
  if (isNestedBlock(value)) {
    return value._block.map(([key]) => key.trim()).filter((key) => key !== "");
  }
  if (Array.isArray(value)) {
    return value.map((item) => String(item).trim()).filter((item) => item !== "");
  }
  return [];
}
function sequenceLooksLost(text2, field) {
  const lines = text2.split(/\r?\n/);
  const firstFence = lines.findIndex((line) => line.trim() === "---");
  if (firstFence === -1) return false;
  if (firstFence !== 0) return false;
  const closingFence = lines.findIndex((line, index) => index > firstFence && line.trim() === "---");
  const block = lines.slice(firstFence + 1, closingFence === -1 ? void 0 : closingFence);
  const keyPattern = new RegExp(`^${field}\\s*:\\s*$`);
  for (let index = 0; index < block.length; index += 1) {
    if (!keyPattern.test(block[index])) continue;
    for (let cursor = index + 1; cursor < block.length; cursor += 1) {
      const next = block[cursor];
      if (next.trim() === "" || next.trim().startsWith("#")) continue;
      return /^\s*-\s/.test(next);
    }
    return false;
  }
  return false;
}
function parseModelRoute(raw) {
  const text2 = oneLine3(raw);
  if (text2 === "") return { route: null, warning: null };
  const slash = text2.indexOf("/");
  if (slash === -1) {
    return {
      route: null,
      warning: `model "${text2}" names no provider; write it as provider/model or omit it to follow the delegating agent`
    };
  }
  const provider = text2.slice(0, slash).trim();
  const model = text2.slice(slash + 1).trim();
  if (provider === "" || model === "") {
    return { route: null, warning: `model "${text2}" is missing half of its provider/model pair, so it was ignored` };
  }
  return { route: { provider, model }, warning: null };
}
function formatModelRoute(route) {
  return route === null ? "" : `${route.provider}/${route.model}`;
}
function isBundleFile(absolutePath) {
  return path8.basename(absolutePath).toLowerCase() === AGENT_FILE.toLowerCase();
}
function deriveName(absolutePath) {
  if (isBundleFile(absolutePath)) return path8.basename(path8.dirname(absolutePath));
  return path8.basename(absolutePath).replace(/\.md$/i, "");
}
function deriveDir(absolutePath) {
  return isBundleFile(absolutePath) ? path8.dirname(absolutePath) : null;
}
function parseAgentDocument(absolutePath, text2, origin) {
  const parsed = parseFrontmatter(text2);
  const declaredName = oneLine3(parsed.data["name"]);
  if (declaredName !== "" && !isAgentName(declaredName)) {
    return { skipped: `Skipping ${absolutePath}: "${declaredName}" is not a valid kebab-case agent name` };
  }
  const name2 = declaredName === "" ? deriveName(absolutePath) : declaredName;
  if (!isAgentName(name2)) {
    return { skipped: `Skipping ${absolutePath}: cannot derive a kebab-case agent name from its path` };
  }
  const description = oneLine3(parsed.data["description"]);
  if (description === "") {
    return { skipped: `Skipping ${absolutePath}: frontmatter description is missing or empty` };
  }
  const body = parsed.body.trim();
  if (body === "") return { skipped: `Skipping ${absolutePath}: the prompt body is empty` };
  const warnings = [];
  const model = parseModelRoute(parsed.data["model"]);
  if (model.warning !== null) warnings.push(`${absolutePath}: ${model.warning}`);
  const team = parseBoolean(parsed.data["team"]) === true;
  const disabled = parseBoolean(parsed.data["disabled"]) === true;
  const whenToUse = oneLine3(parsed.data["whenToUse"]);
  const listOf = (field) => {
    const value = stringList(parsed.data[field]);
    if (value.length === 0 && sequenceLooksLost(text2, field)) {
      warnings.push(
        `${absolutePath}: "${field}" was written as a YAML list, which is not supported; write one comma-separated line`
      );
    }
    return value;
  };
  const card = {
    name: name2,
    // The card carries the full text: the panel shows it and edits it, so a
    // truncated copy here would be written back on save. Only the model-facing
    // catalog truncates (`renderCatalog`), which is where the ceiling belongs.
    description,
    whenToUse: whenToUse === "" ? null : whenToUse,
    model: model.route,
    tools: listOf("tools"),
    disallowedTools: listOf("disallowedTools"),
    mcpServers: listOf("mcpServers"),
    members: team ? listOf("members") : [],
    team,
    disabled,
    // The workspace layer (`override`, `effectiveEnabled`, `paused`) is filled
    // by the catalog, which knows the workspace in view and the override store.
    globalEnabled: !disabled,
    override: "default",
    effectiveEnabled: !disabled,
    path: absolutePath,
    dir: deriveDir(absolutePath),
    source: origin.source,
    category: origin.category,
    rank: origin.rank,
    workspaceRoot: origin.workspaceRoot,
    shadowedBy: null,
    bodyWritable: origin.writable,
    // Counted from the parsed body rather than the file, so the panel's estimate
    // describes what would actually be injected into a child.
    bodyBytes: Buffer.byteLength(body, "utf8")
  };
  return { card, warnings };
}

// src/host/agents/scan.ts
var SCAN_CONCURRENCY2 = 24;
function describeError2(error) {
  if (error instanceof Error) return error.message;
  return String(error);
}
function isMissing4(error) {
  return typeof error === "object" && error !== null && error.code === "ENOENT";
}
async function isDirectory3(absolute) {
  try {
    return (await stat6(absolute)).isDirectory();
  } catch {
    return false;
  }
}
async function readCard(absolute, spec) {
  let text2;
  try {
    text2 = await readFile4(absolute, "utf8");
  } catch (error) {
    return { cards: [], warnings: [`Cannot read ${absolute}: ${describeError2(error)}`] };
  }
  const parsed = parseAgentDocument(absolute, text2, {
    source: spec.source,
    category: spec.category,
    rank: spec.rank,
    workspaceRoot: spec.workspaceRoot,
    writable: spec.writable
  });
  if ("skipped" in parsed) return { cards: [], warnings: [parsed.skipped] };
  return { cards: [parsed.card], warnings: [...parsed.warnings] };
}
async function scanEntry2(spec, entry) {
  if (entry.name.startsWith(".")) return void 0;
  const absolute = path9.join(spec.root, entry.name);
  try {
    if (entry.isDirectory() || entry.isSymbolicLink()) {
      if (!await isDirectory3(absolute)) return void 0;
      const cardPath = path9.join(absolute, AGENT_FILE);
      const info = await stat6(cardPath).catch(() => void 0);
      if (info === void 0 || !info.isFile()) return void 0;
      return await readCard(cardPath, spec);
    }
    if (entry.isFile() && /\.md$/i.test(entry.name)) {
      if (entry.name.toLowerCase() === AGENT_FILE.toLowerCase()) return void 0;
      const bare = entry.name.replace(/\.md$/i, "");
      if (!isAgentName(bare)) {
        return { cards: [], warnings: [`Skipping ${absolute}: "${bare}" is not a valid kebab-case agent name`] };
      }
      return await readCard(absolute, spec);
    }
    return void 0;
  } catch (error) {
    return { cards: [], warnings: [`Cannot scan ${absolute}: ${describeError2(error)}`] };
  }
}
async function scanAgentRoot(spec) {
  const cards = [];
  const warnings = [];
  let entries;
  try {
    entries = await readdir2(spec.root, { withFileTypes: true });
  } catch (error) {
    if (!isMissing4(error)) warnings.push(`Cannot read agent root ${spec.root}: ${describeError2(error)}`);
    return { cards, warnings };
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
      results[index] = await scanEntry2(spec, entry);
    }
  };
  const workers = Math.min(SCAN_CONCURRENCY2, entries.length);
  await Promise.all(Array.from({ length: workers }, () => worker()));
  for (const result of results) {
    if (result === void 0) continue;
    cards.push(...result.cards);
    warnings.push(...result.warnings);
  }
  return { cards, warnings };
}

// src/host/agents/catalog.ts
var EMPTY = { cards: [], warnings: [], shadowedCount: 0, loaded: false };
function cacheKey(workspaceRoot) {
  if (workspaceRoot === null || workspaceRoot === "") return "\0none";
  return path10.resolve(workspaceRoot);
}
function createAgentCatalog(deps) {
  const entries = /* @__PURE__ */ new Map();
  const inFlight = /* @__PURE__ */ new Map();
  const scan = async (workspaceRoot) => {
    const specs = deps.roots(workspaceRoot);
    const results = await Promise.all(specs.map((spec) => scanAgentRoot(spec)));
    const cards = results.flatMap((result) => result.cards);
    const warnings = results.flatMap((result) => result.warnings);
    const merged = mergeAgentCards(cards);
    const decorated = merged.cards.map((card) => withEnablement(card, workspaceRoot));
    entries.set(cacheKey(workspaceRoot), {
      cards: decorated,
      warnings: [...warnings, ...merged.warnings],
      shadowedCount: merged.shadowedCount,
      loaded: true
    });
    return { ...merged, cards: decorated };
  };
  const withEnablement = (card, workspaceRoot) => {
    const globalEnabled = !card.disabled;
    let override = "default";
    if (workspaceRoot !== null && workspaceRoot !== "" && deps.overrides !== void 0) {
      const paused = deps.paused?.(workspaceRoot) === true;
      override = paused ? "default" : deps.overrides.get(workspaceRoot, agentOverrideKey(card.name)) ?? "default";
    }
    const effectiveEnabled = override === "enabled" ? true : override === "disabled" ? false : globalEnabled;
    return {
      ...card,
      globalEnabled,
      override,
      effectiveEnabled,
      paused: deps.paused?.(workspaceRoot ?? "") === true
    };
  };
  const refresh = (workspaceRoot) => {
    const key = cacheKey(workspaceRoot);
    const running = inFlight.get(key);
    if (running !== void 0) return running;
    const started = scan(workspaceRoot).catch((error) => {
      deps.warn(`skill-manager: agent scan failed: ${error instanceof Error ? error.message : String(error)}`);
      entries.delete(key);
      return EMPTY;
    }).finally(() => {
      inFlight.delete(key);
    });
    inFlight.set(key, started);
    return started;
  };
  const cardsFor = async (workspaceRoot) => {
    const entry = entries.get(cacheKey(workspaceRoot));
    if (entry?.loaded === true) return entry.cards;
    const merged = await refresh(workspaceRoot);
    return merged.cards;
  };
  return {
    cachedFor(workspaceRoot) {
      const key = cacheKey(workspaceRoot);
      const entry = entries.get(key);
      if (entry !== void 0) return entry.cards;
      void refresh(workspaceRoot);
      return [];
    },
    cardsFor,
    async inspectFor(workspaceRoot) {
      const entry = entries.get(cacheKey(workspaceRoot));
      if (entry?.loaded === true) {
        return { cards: entry.cards, warnings: entry.warnings, shadowedCount: entry.shadowedCount };
      }
      return refresh(workspaceRoot);
    },
    async bodyOf(workspaceRoot, name2) {
      const cards = await cardsFor(workspaceRoot);
      const card = cards.find((candidate) => candidate.name === name2 && candidate.shadowedBy === null);
      if (card === void 0) return void 0;
      try {
        return parseFrontmatter(await readFile5(card.path, "utf8")).body;
      } catch (error) {
        deps.warn(
          `skill-manager: cannot read agent body ${card.path}: ${error instanceof Error ? error.message : String(error)}`
        );
        return void 0;
      }
    },
    invalidate(workspaceRoot) {
      if (workspaceRoot === void 0 || workspaceRoot === null) {
        entries.clear();
        return;
      }
      entries.delete(cacheKey(workspaceRoot));
    }
  };
}

// src/host/agents/prompt.ts
var AGENT_CATALOG_CONTEXT = "plugin-manager:agent-catalog";
var AGENT_CATALOG_CONTEXT_ORDER = "SUBAGENT_DELEGATION";
var AGENT_CATALOG_CONTEXT_OFFSET = 2;
function routeLabel(route) {
  return `${route.provider}/${route.model}`;
}
function trimStop(value) {
  return value.replace(/[。．.]+$/u, "").trim();
}
function routingText(value) {
  const trimmed = trimStop(value);
  if (trimmed.length <= AGENT_ROUTING_DESCRIPTION_MAX) return trimmed;
  return `${trimmed.slice(0, Math.max(0, AGENT_ROUTING_DESCRIPTION_MAX - 3))}...`;
}
function renderLine(card, options) {
  const parts = [routingText(card.description)];
  const whenToUse = card.whenToUse === null ? "" : routingText(card.whenToUse);
  if (whenToUse !== "") parts.push(whenToUse);
  if (card.team) {
    const members = card.members.length === 0 ? "\uFF08\u672A\u58F0\u660E\u6210\u5458\uFF09" : `\u6210\u5458\uFF1A${card.members.join("\u3001")}`;
    parts.push(`\u56E2\u961F\uFF0C${members}`);
  }
  if (card.model !== null) parts.push(`\u63A8\u8350\u6A21\u578B\uFF1A${routeLabel(card.model)}`);
  return `- \`${card.name}\` \u2014 ${parts.join("\u3002")}`;
}
function renderCatalog(cards, options = {}) {
  const maxChars = options.maxChars ?? AGENTS_PROMPT_MAX_CHARS;
  const usable = cards.filter((card) => card.shadowedBy === null && (card.effectiveEnabled ?? !card.disabled)).slice().sort((left, right) => left.name < right.name ? -1 : left.name > right.name ? 1 : 0);
  if (usable.length === 0) return "";
  const header = `\u53EF\u7528\u5B50\u667A\u80FD\u4F53\uFF08\u7528 \`${DELEGATE_TOOL_NAME}\` \u7684 \`agent\` \u53C2\u6570\u6307\u5B9A\u4E0B\u5217\u540D\u5B57\uFF09\uFF1A`;
  const lines = [header];
  let budget = maxChars - header.length;
  let omitted = 0;
  for (let index = 0; index < usable.length; index += 1) {
    const line = renderLine(usable[index], options);
    const reserve = index === usable.length - 1 ? 0 : 40;
    if (line.length + 1 + reserve > budget) {
      omitted = usable.length - index;
      break;
    }
    lines.push(line);
    budget -= line.length + 1;
  }
  if (omitted > 0) lines.push(`\uFF08\u53E6\u6709 ${omitted} \u4E2A\u672A\u5217\u51FA\uFF09`);
  return lines.join("\n");
}
function registerAgentCatalogContext(runtimeContext, deps) {
  const base = runtimeContext.getContextOrder(AGENT_CATALOG_CONTEXT_ORDER);
  if (!Number.isFinite(base)) {
    deps.warn?.(
      `skill-manager: host has no context order "${AGENT_CATALOG_CONTEXT_ORDER}" (got ${String(base)}); agent catalog disabled`
    );
    return () => void 0;
  }
  return runtimeContext.context({
    name: AGENT_CATALOG_CONTEXT,
    order: base + AGENT_CATALOG_CONTEXT_OFFSET,
    interpolate: false,
    // The catalog is operationally required for the delegate_agent tool; an
    // optional runtime context would disappear when a preset suppresses
    // runtime context while the tool stayed visible.
    required: true,
    text: (context) => {
      const agent = context?.agent;
      const depth = agent?.session.header.delegationDepth ?? 0;
      if (deps.maxDepth !== void 0 && depth >= deps.maxDepth) return "";
      const workspace = agent === void 0 ? null : deps.workspaceOf(context);
      const cards = deps.cachedFor(workspace ?? deps.fallbackWorkspace());
      return renderCatalog(cards, { maxChars: deps.maxChars });
    }
  });
}

// src/host/agents/roots.ts
import { homedir } from "node:os";
import path11 from "node:path";

// src/shared/agent-types.ts
var AGENT_SOURCE_RANK = {
  "workspace-dsh": 100,
  "workspace-agents": 200,
  "workspace-claude": 220,
  custom: 300,
  "global-dsh": 400,
  "global-agents": 500,
  "global-claude": 520
};
var AGENT_SOURCE_CATEGORY = {
  "workspace-dsh": "workspace",
  "workspace-agents": "workspace",
  "workspace-claude": "workspace",
  custom: "global",
  "global-dsh": "global",
  "global-agents": "global",
  "global-claude": "global"
};

// src/host/agents/roots.ts
function makeSpec2(source, root, workspaceRoot, writable) {
  return {
    source,
    category: AGENT_SOURCE_CATEGORY[source],
    rank: AGENT_SOURCE_RANK[source],
    root: path11.resolve(root),
    workspaceRoot,
    writable
  };
}
function resolveAgentRoots(input) {
  const specs = [];
  const seen = /* @__PURE__ */ new Set();
  const push = (spec) => {
    const key = `${spec.source}\0${spec.root}`;
    if (seen.has(key)) return;
    seen.add(key);
    specs.push(spec);
  };
  const claudeHome = input.claudeHome === void 0 ? path11.join(homedir(), ".claude") : input.claudeHome;
  if (input.workspaceRoot !== null && input.workspaceRoot !== "") {
    push(makeSpec2("workspace-dsh", path11.join(input.workspaceRoot, ".dsh", "agents"), input.workspaceRoot, true));
    push(makeSpec2("workspace-agents", path11.join(input.workspaceRoot, ".agents", "agents"), input.workspaceRoot, true));
    push(makeSpec2("workspace-claude", path11.join(input.workspaceRoot, ".claude", "agents"), input.workspaceRoot, false));
  }
  for (const dir of input.customAgentDirs) {
    if (typeof dir !== "string" || dir.trim() === "") continue;
    push(makeSpec2("custom", dir.trim(), null, false));
  }
  if (input.dshHome !== null && input.dshHome !== "") {
    push(makeSpec2("global-dsh", path11.join(input.dshHome, "agents"), null, true));
  }
  if (input.agentsHome !== null && input.agentsHome !== "") {
    push(makeSpec2("global-agents", path11.join(input.agentsHome, "agents"), null, true));
  }
  if (claudeHome !== null && claudeHome !== "") {
    push(makeSpec2("global-claude", path11.join(claudeHome, "agents"), null, false));
  }
  specs.sort((a, b) => a.rank - b.rank || a.root.localeCompare(b.root));
  return specs;
}
function writableRootFor(scope, input) {
  if (scope === "workspace") {
    if (input.workspaceRoot === null || input.workspaceRoot === "") return null;
    return path11.join(input.workspaceRoot, ".dsh", "agents");
  }
  if (input.dshHome === null || input.dshHome === "") return null;
  return path11.join(input.dshHome, "agents");
}

// src/host/agents/tool.ts
function stringProperty(description) {
  return { type: "string", description };
}
function delegateParametersSchema() {
  return {
    type: "object",
    additionalProperties: false,
    properties: {
      agent: stringProperty("\u9884\u7F6E\u89D2\u8272\u7684\u540D\u5B57\uFF0C\u53D6\u81EA\u5F53\u524D\u4F1A\u8BDD\u6CE8\u5165\u7684\u53EF\u7528\u5B50\u667A\u80FD\u4F53\u76EE\u5F55\u3002"),
      task: stringProperty("\u4EA4\u7ED9\u8FD9\u4E2A\u89D2\u8272\u7684\u5B8C\u6574\u4EFB\u52A1\u3002\u5B83\u770B\u4E0D\u5230\u672C\u4F1A\u8BDD\uFF0C\u6240\u4EE5\u8981\u5199\u5168\u3002"),
      description: stringProperty("\u7528\u4E8E\u754C\u9762\u663E\u793A\u7684\u7B80\u77ED\u6807\u9898\uFF0C\u7528\u6237\u5F53\u524D\u8BF7\u6C42\u7684\u8BED\u8A00\uFF0C3\u20135 \u4E2A\u8BCD\u3002")
    },
    required: ["agent", "task"]
  };
}
function delegateOutputSchema() {
  return {
    type: "object",
    additionalProperties: false,
    properties: {
      kind: { type: "string", const: "activation" },
      name: { type: "string" }
    },
    required: ["kind", "name"]
  };
}
function readArgs(raw) {
  if (typeof raw !== "object" || raw === null) return {};
  const record = raw;
  return {
    ...typeof record["agent"] === "string" ? { agent: record["agent"] } : {},
    ...typeof record["task"] === "string" ? { task: record["task"] } : {},
    ...typeof record["description"] === "string" ? { description: record["description"] } : {}
  };
}
function renderRoleGuidance(card, body, canDelegate) {
  const lines = [
    `\u4F60\u73B0\u5728\u626E\u6F14\u9884\u7F6E\u5B50\u667A\u80FD\u4F53\u89D2\u8272\u300C${card.name}\u300D\u3002`,
    "\u4F60\u62E5\u6709\u4E0E\u4E3B\u4F1A\u8BDD\u76F8\u540C\u7684\u5DE5\u5177\u96C6\uFF1B\u6309\u89D2\u8272\u804C\u8D23\u4F7F\u7528\u5B83\u4EEC\u3002",
    "\u4F60\u4E0D\u80FD\u5411\u7528\u6237\u76F4\u63A5\u63D0\u95EE\u2014\u2014\u628A\u9700\u8981\u6F84\u6E05\u7684\u70B9\u5199\u8FDB\u6700\u7EC8\u56DE\u7B54\u3002"
  ];
  if (card.team) {
    const members = card.members.length === 0 ? "\uFF08\u672A\u58F0\u660E\u6210\u5458\uFF09" : card.members.join("\u3001");
    lines.push(
      canDelegate ? `\u8FD9\u662F\u4E00\u4E2A\u56E2\u961F\u89D2\u8272\uFF0C\u6210\u5458\uFF1A${members}\u3002\u4F60\u53EF\u4EE5\u7528 \`${DELEGATE_TOOL_NAME}\` \u628A\u5DE5\u4F5C\u5206\u6D3E\u7ED9\u6210\u5458\u3002` : `\u8FD9\u662F\u4E00\u4E2A\u56E2\u961F\u89D2\u8272\uFF0C\u6210\u5458\uFF1A${members}\u3002\u4F46\u5F53\u524D\u59D4\u6D3E\u6DF1\u5EA6\u5DF2\u5230\u4E0A\u9650\uFF0C\u65E0\u6CD5\u518D\u5206\u6D3E\u6210\u5458\u2014\u2014\u8BF7\u81EA\u5DF1\u5B8C\u6210\u5168\u90E8\u5DE5\u4F5C\uFF0C\u5E76\u5728\u7ED3\u8BBA\u91CC\u8BF4\u660E\u672C\u5E94\u7531\u8C01\u627F\u62C5\u3002`
    );
  }
  lines.push(
    "",
    "---",
    card.description,
    ...card.whenToUse === null ? [] : ["", `\u9002\u7528\u573A\u666F\uFF1A${card.whenToUse}`],
    "",
    body,
    "---",
    "",
    "\u4EE5\u4E0A\u662F\u672C\u89D2\u8272\u7684\u804C\u8D23\u8BF4\u660E\u3002\u4E0B\u9762\u662F\u88AB\u5206\u914D\u7684\u4EFB\u52A1\u3002",
    "",
    "\u7ED3\u675F\u65F6\u8BF7\u7528\u4E0D\u8D85\u8FC7 300 \u5B57\u7ED9\u51FA\uFF1A\u7ED3\u8BBA / \u5173\u952E\u8BC1\u636E / \u672A\u5B8C\u6210\u9879\u3002",
    "\u4E3B\u4F1A\u8BDD\u53EA\u4F1A\u770B\u5230\u8FD9\u6BB5\u6587\u5B57\uFF0C\u770B\u4E0D\u5230\u4F60\u7684\u5DE5\u5177\u8F93\u51FA\u548C\u63A8\u7406\u8FC7\u7A0B\u3002"
  );
  return lines.join("\n");
}
function isDuplicateName(error) {
  if (typeof error !== "object" || error === null) return false;
  const code = error.code;
  return code === "DUPLICATE_AGENT_NAME";
}
function createDelegateTool(deps) {
  const provider = deps.providerName ?? "spawn";
  const definition = {
    name: DELEGATE_TOOL_NAME,
    host: "independent",
    isConcurrencySafe: () => true,
    description: "\u628A\u4E00\u4E2A\u4EFB\u52A1\u59D4\u6D3E\u7ED9\u4E00\u4E2A\u9884\u7F6E\u5B50\u667A\u80FD\u4F53\u89D2\u8272\u3002\u5B50\u667A\u80FD\u4F53\u770B\u4E0D\u5230\u672C\u4F1A\u8BDD\uFF0C\u56E0\u6B64 task \u5FC5\u987B\u81EA\u5305\u542B\u3002\u6BCF\u4E2A\u89D2\u8272\u7684\u4E13\u957F\u5199\u5728\u5B83\u7684\u63CF\u8FF0\u91CC\uFF1B\u89D2\u8272\u7684\u4E13\u5C5E\u6307\u4EE4\u4F1A\u81EA\u52A8\u6CE8\u5165\u5B50\u667A\u80FD\u4F53\u7684\u4E0A\u4E0B\u6587\uFF0C\u4F60\u4E0D\u9700\u8981\u4E5F\u4E0D\u5E94\u8BE5\u590D\u8FF0\u5B83\u4EEC\u3002\u8C03\u7528\u7ACB\u5373\u8FD4\u56DE\uFF0C\u5B50\u667A\u80FD\u4F53\u5728\u540E\u53F0\u5DE5\u4F5C\uFF0C\u7ED3\u675F\u65F6\u4F60\u4F1A\u6536\u5230\u5305\u542B\u5176\u6700\u7EC8\u56DE\u7B54\u7684\u5B8C\u6210\u901A\u77E5\u3002",
    parameters: delegateParametersSchema(),
    output: {
      schema: delegateOutputSchema(),
      render: (_args, value) => {
        const name2 = value.name;
        return [{ type: "text", text: `started subagent ${name2}` }];
      },
      presentationMeta: (_args, value) => ({
        kind: value.kind,
        name: value.name
      })
    },
    async execute(rawArgs, exec) {
      const args = readArgs(rawArgs);
      const parent = exec.agent;
      if (parent === void 0) throw new Error(`\`${DELEGATE_TOOL_NAME}\` \u9700\u8981\u4E00\u4E2A\u8C03\u7528\u5B83\u7684 Agent`);
      const requested = args.agent?.trim() ?? "";
      if (requested === "") throw new Error(`\`${DELEGATE_TOOL_NAME}\` \u9700\u8981\u4E00\u4E2A \`agent\` \u540D\u5B57`);
      if (!isAgentName(requested)) throw new Error(`"${requested}" \u4E0D\u662F\u5408\u6CD5\u7684\u5B50\u667A\u80FD\u4F53\u540D\u5B57`);
      const task = args.task?.trim() ?? "";
      if (task === "") throw new Error(`\`${DELEGATE_TOOL_NAME}\` \u9700\u8981\u4E00\u4E2A \`task\` \u4EFB\u52A1\u63CF\u8FF0`);
      const workspace = deps.workspaceFor(exec) ?? deps.fallbackWorkspace();
      const cards = await deps.cardsFor(workspace);
      const available = cards.filter((card2) => card2.shadowedBy === null && (card2.effectiveEnabled ?? !card2.disabled));
      const card = available.find((candidate) => candidate.name === requested);
      if (card === void 0) {
        const names = available.map((candidate) => candidate.name).sort();
        throw new Error(
          `\u672A\u77E5\u7684\u5B50\u667A\u80FD\u4F53\u89D2\u8272 "${requested}"\u3002\u53EF\u7528\uFF1A${names.length === 0 ? "\uFF08\u5F53\u524D\u5DE5\u4F5C\u533A\u6CA1\u6709\u53EF\u7528\u7684\u5B50\u667A\u80FD\u4F53\uFF09" : names.join("\u3001")}`
        );
      }
      const body = (await deps.bodyOf(workspace, card.name))?.trim() ?? "";
      if (body === "") throw new Error(`\u89D2\u8272 "${card.name}" \u7684\u63D0\u793A\u8BCD\u6B63\u6587\u4E3A\u7A7A\uFF0C\u65E0\u6CD5\u59D4\u6D3E`);
      const childDepth = (parent.session.header.delegationDepth ?? 0) + 1;
      const canDelegate = deps.maxDepth === void 0 || childDepth < deps.maxDepth;
      const prompt = [
        { type: "text", text: renderRoleGuidance(card, body, canDelegate) },
        { type: "text", text: `# \u4EFB\u52A1

${task}` }
      ];
      const route = card.model;
      const base = {
        provider,
        label: args.description?.trim() || card.name,
        prompt,
        parent,
        signal: exec.signal,
        delivery: "parent",
        ...route === null ? {} : { agentOptions: { provider: route.provider, model: route.model } },
        ...deps.maxDepth === void 0 ? {} : { maxDepth: deps.maxDepth }
      };
      let started;
      try {
        started = await deps.subagents.startActivation({ ...base, name: card.name });
      } catch (error) {
        if (!isDuplicateName(error)) throw error;
        started = await deps.subagents.startActivation(base);
      }
      return { kind: "activation", name: started.name };
    }
  };
  return deps.define === void 0 ? definition : deps.define(definition);
}

// src/host/agents/store.ts
import { existsSync } from "node:fs";
import { mkdir as mkdir2, readFile as readFile6, rename as rename2 } from "node:fs/promises";
import path12 from "node:path";
var AgentStoreError = class extends Error {
  code;
  constructor(code, message) {
    super(message);
    this.name = "AgentStoreError";
    this.code = code;
  }
};
async function io(action, step) {
  try {
    return await step();
  } catch (error) {
    if (error instanceof AgentStoreError) throw error;
    throw new AgentStoreError("io", `${action}: ${error instanceof Error ? error.message : String(error)}`);
  }
}
function draftFrontmatter(draft) {
  const data = {
    name: draft.name,
    description: draft.description
  };
  const whenToUse = draft.whenToUse?.trim() ?? "";
  if (whenToUse !== "") data["whenToUse"] = whenToUse;
  const model = formatModelRoute(parseModelRoute(draft.model).route);
  if (model !== "") data["model"] = model;
  if (draft.team === true) {
    data["team"] = true;
    const members = (draft.members ?? "").split(",").map((member) => member.trim()).filter((member) => member !== "");
    if (members.length > 0) data["members"] = members.join(", ");
  }
  return data;
}
var MANAGED_FRONTMATTER_KEYS = ["name", "description", "whenToUse", "model", "team", "members"];
function saveFrontmatter(draft, existing) {
  const data = { ...existing ?? {} };
  for (const key of MANAGED_FRONTMATTER_KEYS) delete data[key];
  return { ...data, ...draftFrontmatter(draft) };
}
function assertDraft(draft) {
  if (!isAgentName(draft.name)) throw new AgentStoreError("invalid", "\u5B50\u667A\u80FD\u4F53\u540D\u5B57\u5FC5\u987B\u662F kebab-case\uFF08\u5C0F\u5199\u5B57\u6BCD\u3001\u6570\u5B57\u3001\u8FDE\u5B57\u7B26\uFF09");
  if (draft.description.trim() === "") {
    throw new AgentStoreError("invalid", "\u63CF\u8FF0\u4E0D\u80FD\u4E3A\u7A7A\u2014\u2014\u5B83\u662F\u4E3B\u6A21\u578B\u9009\u62E9\u89D2\u8272\u65F6\u552F\u4E00\u80FD\u770B\u5230\u7684\u6587\u5B57");
  }
  if (draft.body.trim() === "") throw new AgentStoreError("invalid", "\u63D0\u793A\u8BCD\u6B63\u6587\u4E0D\u80FD\u4E3A\u7A7A");
  if (Buffer.byteLength(draft.body, "utf8") > AGENT_BODY_MAX) {
    throw new AgentStoreError("invalid", `\u63D0\u793A\u8BCD\u6B63\u6587\u8D85\u8FC7 ${AGENT_BODY_MAX} \u5B57\u8282\u4E0A\u9650`);
  }
  const route = parseModelRoute(draft.model);
  if (route.warning !== null) throw new AgentStoreError("invalid", route.warning);
}
function requireCard(cards, name2) {
  const card = cards.find((candidate) => candidate.name === name2 && candidate.shadowedBy === null);
  if (card === void 0) throw new AgentStoreError("not-found", `\u672A\u627E\u5230\u5B50\u667A\u80FD\u4F53 "${name2}"`);
  return card;
}
function createAgentStore(deps) {
  const targetOf = (root, name2) => path12.join(root, `${name2}.md`);
  const invalidateFor = (category, workspaceRoot) => {
    if (category === "workspace") deps.catalog.invalidate(workspaceRoot);
    else deps.catalog.invalidate();
  };
  return {
    async save(scope, workspaceRoot, draft) {
      assertDraft(draft);
      let root;
      let target;
      let category = scope;
      let existingDir = null;
      let existingData;
      if (draft.existingPath !== void 0 && draft.existingPath !== "") {
        const wanted = path12.resolve(draft.existingPath);
        const existing = (await deps.catalog.cardsFor(workspaceRoot)).find((candidate) => path12.resolve(candidate.path) === wanted);
        if (existing === void 0) {
          throw new AgentStoreError("not-found", `\u672A\u627E\u5230\u8981\u7F16\u8F91\u7684\u5B50\u667A\u80FD\u4F53 "${draft.name}"`);
        }
        if (existing.name !== draft.name) {
          throw new AgentStoreError("invalid", "\u4E0D\u80FD\u901A\u8FC7\u7F16\u8F91\u4FEE\u6539\u5B50\u667A\u80FD\u4F53\u540D\u5B57\uFF1B\u8BF7\u65B0\u5EFA\u4E00\u4E2A\u518D\u5220\u9664\u65E7\u7684");
        }
        if (!existing.bodyWritable) {
          throw new AgentStoreError(
            "read-only",
            `"${existing.name}" \u6765\u81EA\u5916\u90E8\u76EE\u5F55\uFF08${existing.source}\uFF09\uFF0C\u8FD9\u91CC\u4E0D\u80FD\u7F16\u8F91\uFF1B\u8BF7\u6539\u7528\u300C\u590D\u5236\u5230\u6211\u7684\u76EE\u5F55\u300D`
          );
        }
        if (existing.shadowedBy !== null) {
          throw new AgentStoreError("conflict", `"${existing.name}" \u5DF2\u88AB\u540C\u540D\u5361\u7247\u8986\u76D6\uFF0C\u8BF7\u7F16\u8F91\u80DC\u51FA\u7684\u90A3\u4E00\u5F20`);
        }
        target = existing.path;
        root = existing.dir === null ? path12.dirname(existing.path) : path12.dirname(existing.dir);
        category = existing.category;
        existingDir = existing.dir;
        existingData = parseFrontmatter(await io("read the agent card", () => readFile6(existing.path, "utf8"))).data;
      } else {
        const resolved = deps.rootFor(scope, workspaceRoot);
        if (resolved === null) {
          throw new AgentStoreError(
            "invalid",
            scope === "workspace" ? "\u6CA1\u6709\u53EF\u7528\u5DE5\u4F5C\u533A\uFF0C\u65E0\u6CD5\u4FDD\u5B58\u5230\u5DE5\u4F5C\u533A" : "\u6CA1\u6709\u914D\u7F6E DSH \u4E3B\u76EE\u5F55\uFF0C\u65E0\u6CD5\u4FDD\u5B58\u5230\u5168\u5C40"
          );
        }
        root = resolved;
        target = targetOf(root, draft.name);
        const bundle = path12.join(root, draft.name, AGENT_FILE);
        if (existsSync(target) || existsSync(bundle)) {
          throw new AgentStoreError(
            "conflict",
            `"${draft.name}" \u5DF2\u5B58\u5728\u4E8E\u76EE\u6807\u76EE\u5F55\uFF1B\u8BF7\u6539\u4E3A\u7F16\u8F91\u5DF2\u6709\u5361\u7247\uFF0C\u6216\u5148\u5220\u9664\u518D\u65B0\u5EFA`
          );
        }
      }
      await io("create the agent directory", () => mkdir2(existingDir ?? root, { recursive: true }));
      const text2 = serializeFrontmatter({
        data: saveFrontmatter(draft, existingData),
        body: `
${draft.body.trim()}
`,
        hasFrontmatter: true
      });
      await io("write the agent card", () => writeDocumentAtomic(target, text2));
      invalidateFor(category, workspaceRoot);
      return { name: draft.name, path: target, root };
    },
    async remove(workspaceRoot, name2) {
      const cards = await deps.catalog.cardsFor(workspaceRoot);
      const card = requireCard(cards, name2);
      if (!card.bodyWritable) {
        throw new AgentStoreError(
          "read-only",
          `"${card.name}" \u6765\u81EA\u5916\u90E8\u76EE\u5F55\uFF08${card.source}\uFF09\uFF0C\u8FD9\u91CC\u4E0D\u80FD\u5220\u9664\uFF1B\u8BF7\u6539\u7528\u300C\u590D\u5236\u5230\u6211\u7684\u76EE\u5F55\u300D`
        );
      }
      const target = card.dir ?? card.path;
      const source = card.dir === null ? card.path : target;
      const trash = path12.join(path12.dirname(source), ".trash");
      await io("create the trash directory", () => mkdir2(trash, { recursive: true }));
      const stamp = (/* @__PURE__ */ new Date()).toISOString().replace(/[:.]/g, "-");
      const base = card.dir === null ? `${card.name}.md` : path12.basename(source);
      const moved = path12.join(trash, `${base}-${stamp}`);
      await io("move the agent card to trash", () => rename2(source, moved));
      invalidateFor(card.category, workspaceRoot);
      return { name: card.name, trashed: moved, unlinked: false };
    },
    async copy(workspaceRoot, name2, scope) {
      const cards = await deps.catalog.cardsFor(workspaceRoot);
      const card = requireCard(cards, name2);
      const root = deps.rootFor(scope, workspaceRoot);
      if (root === null) {
        throw new AgentStoreError(
          "invalid",
          scope === "workspace" ? "\u6CA1\u6709\u53EF\u7528\u5DE5\u4F5C\u533A\uFF0C\u65E0\u6CD5\u590D\u5236\u5230\u5DE5\u4F5C\u533A" : "\u6CA1\u6709\u914D\u7F6E DSH \u4E3B\u76EE\u5F55\uFF0C\u65E0\u6CD5\u590D\u5236\u5230\u5168\u5C40"
        );
      }
      const raw = await io("read the agent card", () => readFile6(card.path, "utf8"));
      const parsed = parseFrontmatter(raw);
      await io("create the destination directory", () => mkdir2(root, { recursive: true }));
      const target = targetOf(root, card.name);
      if (existsSync(target) || existsSync(path12.join(root, card.name, AGENT_FILE))) {
        throw new AgentStoreError(
          "conflict",
          `"${card.name}" already exists in the destination; delete it or rename first`
        );
      }
      const data = { ...parsed.data, name: card.name };
      const text2 = serializeFrontmatter({ data, body: parsed.body, hasFrontmatter: true });
      await io("write the copied agent card", () => writeDocumentAtomic(target, text2));
      if (scope === "global" || card.category === "global") deps.catalog.invalidate();
      else deps.catalog.invalidate(workspaceRoot);
      return { name: card.name, path: target };
    },
    async setGlobal(workspaceRoot, name2, enabled) {
      const cards = await deps.catalog.cardsFor(workspaceRoot);
      const card = requireCard(cards, name2);
      if (!card.bodyWritable) {
        throw new AgentStoreError(
          "read-only",
          `"${card.name}" \u6765\u81EA\u5916\u90E8\u76EE\u5F55\uFF08${card.source}\uFF09\uFF0C\u8FD9\u91CC\u4E0D\u80FD\u7F16\u8F91\uFF1B\u8BF7\u6539\u7528\u300C\u590D\u5236\u5230\u6211\u7684\u76EE\u5F55\u300D`
        );
      }
      const raw = await io("read the agent card", () => readFile6(card.path, "utf8"));
      const parsed = parseFrontmatter(raw);
      const data = { ...parsed.data };
      if (enabled) delete data["disabled"];
      else data["disabled"] = true;
      const text2 = serializeFrontmatter({ data, body: parsed.body, hasFrontmatter: true });
      await io("write the agent card", () => writeDocumentAtomic(card.path, text2));
      invalidateFor(card.category, workspaceRoot);
      return { name: card.name, path: card.path, enabled };
    }
  };
}

// src/host/agents/routes.ts
import path13 from "node:path";
function asWorkspace2(raw) {
  if (typeof raw !== "string" || raw.trim() === "") return void 0;
  const value = raw.trim();
  if (!path13.isAbsolute(value)) return void 0;
  return path13.resolve(value);
}
async function resolveWorkspace2(deps, raw) {
  const explicit = asWorkspace2(raw);
  if (explicit !== void 0) return explicit;
  return deps.defaultWorkspace();
}
function optionalField(body, key) {
  const value = body[key];
  return typeof value === "string" && value.trim() !== "" ? value.trim() : void 0;
}
function statusOf(error) {
  switch (error.code) {
    case "invalid":
      return 400;
    case "not-found":
      return 404;
    case "conflict":
      return 409;
    case "read-only":
      return 403;
    default:
      return 500;
  }
}
function createAgentRoutes(deps) {
  const wrap = (handler) => async (request, response) => {
    if (!isLoopbackRequest(request)) {
      writeJson(response, 403, { error: "forbidden: this route only accepts local same-origin requests" });
      return;
    }
    if (deps.enabled !== void 0 && !deps.enabled()) {
      writeJson(response, 403, { error: "the agents module is disabled in settings" });
      return;
    }
    try {
      await handler(request, response, new URL(request.url ?? "/", "http://localhost"));
    } catch (error) {
      if (error instanceof RouteError) {
        writeJson(response, error.status, { error: error.message });
        return;
      }
      deps.warn(error);
      writeJson(response, 500, { error: messageOf3(error) });
    }
  };
  const list = wrap(async (_request, response, url) => {
    const workspace = await resolveWorkspace2(deps, queryParam(url.searchParams, "workspace"));
    const scope = await canonicalWorkspaceRoot(workspace);
    const paused = deps.lifecycle?.isPaused(scope) === true;
    if (paused) deps.catalog.invalidate(workspace);
    deps.catalog.invalidate(workspace);
    const merged = await deps.catalog.inspectFor(workspace);
    const payload = {
      workspace,
      cards: merged.cards,
      warnings: merged.warnings,
      shadowedCount: merged.shadowedCount,
      delegationReady: deps.delegationReady(),
      ...deps.delegationNotes === void 0 ? {} : { delegationNotes: deps.delegationNotes() },
      ...deps.lifecycle === void 0 ? {} : { restorable: deps.lifecycle.restorable(scope) }
    };
    writeJson(response, 200, payload);
  });
  const read = wrap(async (_request, response, url) => {
    const name2 = queryParam(url.searchParams, "name");
    if (name2 === void 0 || !isAgentName(name2)) throw new RouteError(400, "name must be kebab-case");
    const workspace = await resolveWorkspace2(deps, queryParam(url.searchParams, "workspace"));
    const merged = await deps.catalog.inspectFor(workspace);
    const card = merged.cards.find((candidate) => candidate.name === name2 && candidate.shadowedBy === null);
    if (card === void 0) throw new RouteError(404, `no agent named "${name2}"`);
    const body = await deps.catalog.bodyOf(workspace, name2);
    if (body === void 0) throw new RouteError(404, `cannot read the body of "${name2}"`);
    const detail = { ...card, body };
    writeJson(response, 200, detail);
  });
  const save = wrap(async (request, response) => {
    const body = await readJsonBody(request, JSON_BODY_MAX);
    if (body === null) throw new RouteError(400, "invalid JSON body");
    const name2 = String(body["name"] ?? "");
    if (!isAgentName(name2)) throw new RouteError(400, "name must be kebab-case");
    const scope = body["scope"] === "global" ? "global" : "workspace";
    const description = String(body["description"] ?? "").trim();
    if (description === "") throw new RouteError(400, "description is required");
    const workspace = await resolveWorkspace2(deps, body["workspace"]);
    try {
      const result = await deps.store.save(scope, workspace, {
        name: name2,
        description,
        whenToUse: optionalField(body, "whenToUse"),
        model: optionalField(body, "model"),
        team: body["team"] === true,
        members: optionalField(body, "members"),
        body: String(body["body"] ?? ""),
        existingPath: optionalField(body, "existingPath")
      });
      writeJson(response, 200, result);
    } catch (error) {
      if (error instanceof AgentStoreError) throw new RouteError(statusOf(error), error.message);
      throw error;
    }
  });
  const remove = wrap(async (request, response) => {
    const body = await readJsonBody(request, JSON_BODY_MAX);
    if (body === null) throw new RouteError(400, "invalid JSON body");
    const name2 = String(body["name"] ?? "");
    if (!isAgentName(name2)) throw new RouteError(400, "name must be kebab-case");
    const workspace = await resolveWorkspace2(deps, body["workspace"]);
    try {
      const result = await deps.store.remove(workspace, name2);
      writeJson(response, 200, result);
    } catch (error) {
      if (error instanceof AgentStoreError) throw new RouteError(statusOf(error), error.message);
      throw error;
    }
  });
  const copy = wrap(async (request, response) => {
    const body = await readJsonBody(request, JSON_BODY_MAX);
    if (body === null) throw new RouteError(400, "invalid JSON body");
    const name2 = String(body["name"] ?? "");
    if (!isAgentName(name2)) throw new RouteError(400, "name must be kebab-case");
    const scope = body["scope"] === "global" ? "global" : "workspace";
    const workspace = await resolveWorkspace2(deps, body["workspace"]);
    try {
      const result = await deps.store.copy(workspace, name2, scope);
      writeJson(response, 200, result);
    } catch (error) {
      if (error instanceof AgentStoreError) throw new RouteError(statusOf(error), error.message);
      throw error;
    }
  });
  const setGlobal = wrap(async (request, response) => {
    const body = await readJsonBody(request, JSON_BODY_MAX);
    if (body === null) throw new RouteError(400, "invalid JSON body");
    const name2 = String(body["name"] ?? "");
    if (!isAgentName(name2)) throw new RouteError(400, "name must be kebab-case");
    const enabled = body["enabled"];
    if (typeof enabled !== "boolean") throw new RouteError(400, "expected { name, enabled }");
    const workspace = await resolveWorkspace2(deps, body["workspace"]);
    const scope = await canonicalWorkspaceRoot(workspace);
    if (deps.lifecycle?.isPaused(scope) === true) {
      throw new RouteError(409, "this workspace has a retired configuration; restore or discard it first");
    }
    try {
      const result = await deps.store.setGlobal(workspace, name2, enabled);
      if (deps.overrides !== void 0) {
        await deps.overrides.set(scope, agentOverrideKey(name2), "default");
      }
      writeJson(response, 200, { ok: true, ...result, workspace });
    } catch (error) {
      if (error instanceof AgentStoreError) throw new RouteError(statusOf(error), error.message);
      throw error;
    }
  });
  const setOverride = wrap(async (request, response) => {
    const body = await readJsonBody(request, JSON_BODY_MAX);
    if (body === null) throw new RouteError(400, "invalid JSON body");
    const name2 = String(body["name"] ?? "");
    if (!isAgentName(name2)) throw new RouteError(400, "name must be kebab-case");
    const override = body["override"];
    if (override !== "enabled" && override !== "disabled" && override !== "default") {
      throw new RouteError(400, "expected override: 'enabled' | 'disabled' | 'default'");
    }
    if (deps.overrides === void 0) throw new RouteError(503, "the override store is unavailable in this composition");
    const workspace = await resolveWorkspace2(deps, body["workspace"]);
    const scope = await canonicalWorkspaceRoot(workspace);
    if (deps.lifecycle?.isPaused(scope) === true) {
      throw new RouteError(409, "this workspace has a retired configuration; restore or discard it first");
    }
    await deps.overrides.set(scope, agentOverrideKey(name2), override);
    deps.catalog.invalidate(workspace);
    writeJson(response, 200, { ok: true, name: name2, override, workspace });
  });
  const table = [
    { path: ROUTES.agents, handler: list },
    { path: ROUTES.agentRead, handler: read },
    { path: ROUTES.agentSave, handler: save },
    { path: ROUTES.agentDelete, handler: remove },
    { path: ROUTES.agentCopy, handler: copy },
    { path: ROUTES.agentSetGlobal, handler: setGlobal },
    { path: ROUTES.agentSetOverride, handler: setOverride }
  ];
  return table.map((route) => ({
    kind: "exact",
    path: route.path,
    auth: "anonymous",
    handler: route.handler
  }));
}

// src/host/routes/index.ts
import { existsSync as existsSync2 } from "node:fs";
import { mkdir as mkdir4, readFile as readFile8, readdir as readdir5, rename as rename3, rm as rm2, stat as stat9, writeFile as writeFile2 } from "node:fs/promises";
import path16 from "node:path";

// src/shared/settings.ts
var WORKSPACE_RULES = ["registry-first", "latest-session"];
var INSTALL_HOMES = ["dsh", "agents"];
var INSTALL_MODES = ["copy", "link"];
var PREVIEW_LAYERINGS = ["squeeze", "overlay"];
var MODULE_IDS = ["mcp", "agents", "skills", "rules"];
var SETTINGS_VERSION = 3;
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
  preview: { layering: "squeeze" },
  // Every module starts enabled; a user can switch any one off in Settings
  // without uninstalling the whole plugin.
  modules: { mcp: true, agents: true, skills: true, rules: true }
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
function recordOf2(value) {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return {};
  return value;
}
function daysOf(value) {
  if (typeof value !== "number" || !Number.isInteger(value)) return void 0;
  if (value < RETENTION_DAYS_MIN || value > RETENTION_DAYS_MAX) return void 0;
  return value;
}
function installDefaultOf(raw, fallback) {
  const source = recordOf2(raw);
  return {
    home: isInstallHome(source["home"]) ? source["home"] : fallback.home,
    mode: isInstallMode(source["mode"]) ? source["mode"] : fallback.mode
  };
}
function sanitizeSettings(raw) {
  const source = recordOf2(raw);
  const notices = recordOf2(source["notices"]);
  const retention = recordOf2(source["retention"]);
  const install = recordOf2(source["install"]);
  const preview = recordOf2(source["preview"]);
  const modules = recordOf2(source["modules"]);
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
    },
    modules: {
      mcp: typeof modules["mcp"] === "boolean" ? modules["mcp"] : DEFAULT_SETTINGS.modules.mcp,
      agents: typeof modules["agents"] === "boolean" ? modules["agents"] : DEFAULT_SETTINGS.modules.agents,
      skills: typeof modules["skills"] === "boolean" ? modules["skills"] : DEFAULT_SETTINGS.modules.skills,
      rules: typeof modules["rules"] === "boolean" ? modules["rules"] : DEFAULT_SETTINGS.modules.rules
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
    preview: { ...base.preview, ...patch.preview },
    modules: { ...base.modules, ...patch.modules }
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
    const notices = recordOf2(source["notices"]);
    if (notices["workspaceDisable"] !== void 0) {
      if (typeof notices["workspaceDisable"] !== "boolean") {
        return { ok: false, error: "notices.workspaceDisable must be a boolean" };
      }
      patch.notices = { workspaceDisable: notices["workspaceDisable"] };
    }
  }
  if (source["retention"] !== void 0) {
    const retention = recordOf2(source["retention"]);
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
    const install = recordOf2(source["install"]);
    const parsed = {};
    for (const target of ["global", "workspace"]) {
      if (install[target] === void 0) continue;
      const entry = recordOf2(install[target]);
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
    const preview = recordOf2(source["preview"]);
    if (preview["layering"] !== void 0) {
      if (!isPreviewLayering(preview["layering"])) {
        return { ok: false, error: `preview.layering must be one of ${PREVIEW_LAYERINGS.join(", ")}` };
      }
      patch.preview = { layering: preview["layering"] };
    }
  }
  if (source["modules"] !== void 0) {
    const modules = source["modules"];
    if (typeof modules !== "object" || modules === null || Array.isArray(modules)) {
      return { ok: false, error: "modules must be an object" };
    }
    const parsed = {};
    for (const id of MODULE_IDS) {
      const value = modules[id];
      if (value === void 0) continue;
      if (typeof value !== "boolean") {
        return { ok: false, error: `modules.${id} must be a boolean` };
      }
      parsed[id] = value;
    }
    if (Object.keys(parsed).length > 0) patch.modules = parsed;
  }
  return { ok: true, patch };
}

// src/host/install/sources.ts
import { readdir as readdir3, readFile as readFile7, stat as stat7 } from "node:fs/promises";
import path14 from "node:path";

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
function messageOf7(error) {
  return error instanceof Error ? error.message : String(error);
}
async function readTreeFile(file) {
  if (file.data !== null) return file.data;
  if (file.absolute === null) throw new Error(`install: no readable source for ${file.path}`);
  return readFile7(file.absolute);
}
async function walkFolder(folderPath) {
  const files = [];
  const visited = /* @__PURE__ */ new Set();
  let total = 0;
  const walk = async (absolute, prefix, depth) => {
    const resolved = path14.resolve(absolute).toLowerCase();
    if (visited.has(resolved)) return;
    visited.add(resolved);
    const entries = await readdir3(absolute, { withFileTypes: true }).catch(() => void 0);
    if (entries === void 0) return;
    for (const entry of entries) {
      const childAbsolute = path14.join(absolute, entry.name);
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
        const info2 = await stat7(childAbsolute).catch(() => void 0);
        if (info2?.isDirectory() === true) {
          await descend();
          continue;
        }
        if (info2?.isFile() !== true) continue;
      } else if (!entry.isFile()) {
        continue;
      }
      const info = await stat7(childAbsolute).catch(() => void 0);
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
  await walk(path14.resolve(folderPath), "", 0);
  return files;
}
function bundleRoots(files) {
  const roots = /* @__PURE__ */ new Set();
  for (const file of files) {
    if (path14.posix.basename(file.path) !== SKILL_FILE2) continue;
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
  const folder = root === "" ? fallbackName : path14.posix.basename(root);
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
      warnings.push(`install: cannot read ${joinPosix(root, SKILL_FILE2)}: ${messageOf7(error)}`);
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
        source: wanted === "" ? root : path14.posix.join(root, wanted),
        warnings: []
      };
    }
  };
}
async function openFolderSource(folderPath, hintName) {
  const info = await stat7(folderPath).catch(() => void 0);
  if (info === void 0 || !info.isDirectory()) {
    throw new Error(`install: cannot read folder ${folderPath}`);
  }
  const root = path14.resolve(folderPath);
  let cached;
  const files = () => {
    cached ??= walkFolder(root);
    return cached;
  };
  return sourceOf(root, files, hintName ?? path14.basename(root));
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
    return { owner: owner2, repo: repo2, ref: ref2, skillDir: path14.posix.dirname(filePath2) };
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
  const skillDir = filePath.toLowerCase().endsWith("/skill.md") ? path14.posix.dirname(filePath) : filePath;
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
  const folder = path14.posix.basename(location.skillDir);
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
    warnings.push(`install: could not list sibling files (${messageOf7(error)})`);
  }
  return { files, source: `github:${location.owner}/${location.repo}/${location.skillDir}`, warnings };
}

// src/host/install/writer.ts
import { lstat as lstat3, mkdir as mkdir3, readdir as readdir4, rm, stat as stat8, symlink, writeFile } from "node:fs/promises";
import path15 from "node:path";
function destinationRoot(request) {
  const home = request.home ?? "dsh";
  if (request.target === "global") {
    const base = home === "agents" ? request.agentsHome : request.dshHome;
    return path15.join(base, "skills");
  }
  if (request.workspaceRoot === null || request.workspaceRoot === "") {
    throw new Error("install: a workspace install needs a workspace");
  }
  return path15.join(request.workspaceRoot, home === "agents" ? ".agents" : ".dsh", "skills");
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
  const entries = await readdir4(directory).catch(() => void 0);
  if (entries === void 0) return true;
  return entries.every((entry) => entry.startsWith("."));
}
async function resolveDestination(request) {
  const root = destinationRoot(request);
  const directory = path15.join(root, request.name);
  const wanted = request.mode ?? "copy";
  const linkSource = request.linkSource ?? null;
  const warnings = [];
  if (wanted !== "link") return { root, directory, linked: false, warnings };
  if (linkSource === null || linkSource === "") {
    warnings.push("install: this source has no lasting folder to link to, so it was copied instead");
    return { root, directory, linked: false, warnings };
  }
  const source = path15.resolve(linkSource);
  if (source === path15.resolve(directory)) {
    warnings.push("install: the source is already the destination, so it was left as it is");
    return { root, directory, linked: false, warnings };
  }
  const info = await stat8(source).catch(() => void 0);
  if (info === void 0 || !info.isDirectory()) {
    warnings.push("install: the source folder is gone, so the skill was copied instead");
    return { root, directory, linked: false, warnings };
  }
  return { root, directory, linked: true, warnings };
}
async function linkDirectory(directory, source) {
  await mkdir3(path15.dirname(directory), { recursive: true });
  const type = process.platform === "win32" ? "junction" : "dir";
  await symlink(path15.resolve(source), directory, type);
}
async function writeBundle(request) {
  if (!isSkillName(request.name)) {
    throw new Error("install: name must be kebab-case");
  }
  const destination = await resolveDestination(request);
  const warnings = [...request.bundle.warnings, ...destination.warnings];
  const link = await lstat3(destination.directory).catch(() => void 0);
  const existing = await stat8(destination.directory).catch(() => void 0);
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
    const sourceName = path15.basename(path15.resolve(source));
    if (sourceName !== request.name) {
      warnings.push(
        `install: linked as "${request.name}" but SKILL.md still lives in "${sourceName}"; the link was not rewritten`
      );
    }
    return {
      installed: [{ name: request.name, path: path15.join(destination.directory, "SKILL.md") }],
      skipped: [],
      warnings
    };
  }
  const { files, note } = normalizeSkillFile(request.bundle.files, request.name);
  if (note !== null) warnings.push(note);
  await mkdir3(destination.directory, { recursive: true });
  for (const file of files) {
    const target = path15.resolve(destination.directory, file.relativePath);
    if (!target.startsWith(path15.resolve(destination.directory) + path15.sep) && target !== path15.resolve(destination.directory)) {
      throw new Error(`install: refusing to write outside the bundle: ${file.relativePath}`);
    }
    await mkdir3(path15.dirname(target), { recursive: true });
    await writeFile(target, file.data);
  }
  return {
    installed: [{ name: request.name, path: path15.join(destination.directory, "SKILL.md") }],
    skipped: [],
    warnings
  };
}

// src/host/routes/index.ts
function asWorkspace3(raw) {
  if (typeof raw !== "string" || raw.trim() === "") return void 0;
  const value = raw.trim();
  if (!path16.isAbsolute(value)) return void 0;
  return path16.resolve(value);
}
async function resolveWorkspace3(deps, raw) {
  const explicit = asWorkspace3(raw);
  if (explicit !== void 0) return explicit;
  return deps.defaultWorkspace();
}
function createRoutes(deps) {
  const wrap = (handler) => async (request, response) => {
    if (!isLoopbackRequest(request)) {
      writeJson(response, 403, { error: "forbidden: this route only accepts local same-origin requests" });
      return;
    }
    try {
      await handler(request, response, new URL(request.url ?? "/", "http://localhost"));
    } catch (error) {
      if (error instanceof RouteError) {
        writeJson(response, error.status, { error: error.message });
        return;
      }
      deps.warn(error);
      writeJson(response, 500, { error: messageOf3(error) });
    }
  };
  const requireSkills = () => {
    if (deps.skillsEnabled !== void 0 && !deps.skillsEnabled()) {
      throw new RouteError(403, "the skills module is disabled in settings");
    }
  };
  const list = wrap(async (_request, response, url) => {
    requireSkills();
    await deps.settingsReady;
    deps.invalidate();
    await deps.lifecycle.run();
    const workspace = await resolveWorkspace3(deps, queryParam(url.searchParams, "workspace"));
    await deps.storeReady;
    writeJson(response, 200, await deps.catalog.build(workspace));
  });
  const workspaces = wrap(async (_request, response, url) => {
    requireSkills();
    await deps.settingsReady;
    deps.invalidate();
    const workspace = await resolveWorkspace3(deps, queryParam(url.searchParams, "workspace"));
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
      const saved = await deps.settingsStore.update(parsed.patch);
      deps.onSettingsChange?.(saved);
      writeJson(response, 200, saved);
      return;
    }
    await deps.lifecycle.run();
    writeJson(response, 200, deps.settingsStore.get());
  });
  const restore = wrap(async (request, response) => {
    const body = await readJsonBody(request, JSON_BODY_MAX);
    if (body === null) throw new RouteError(400, "invalid JSON body");
    const rawRoot = body["root"];
    if (typeof rawRoot !== "string" || !path16.isAbsolute(rawRoot)) {
      throw new RouteError(400, "root must be an absolute path");
    }
    const decision = body["restore"];
    if (typeof decision !== "boolean") throw new RouteError(400, "restore must be a boolean");
    await deps.storeReady;
    await deps.settingsReady;
    await deps.lifecycle.decide(path16.resolve(rawRoot), decision);
    deps.invalidate();
    writeJson(response, 200, { root: path16.resolve(rawRoot), restored: decision });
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
    requireSkills();
    const name2 = queryParam(url.searchParams, "name");
    const skillPath = queryParam(url.searchParams, "path");
    if (name2 === void 0 || !isSkillName(name2) || skillPath === void 0) {
      throw new RouteError(400, "expected ?name=&path=");
    }
    const workspace = await resolveWorkspace3(deps, queryParam(url.searchParams, "workspace"));
    const skill = await deps.catalog.find(workspace, name2, skillPath);
    if (skill === void 0) throw new RouteError(404, "skill not found at that path");
    if (skill.path === null) throw new RouteError(400, "this skill has no editable file");
    const parsed = parseFrontmatter(await readFile8(skill.path, "utf8"));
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
    requireSkills();
    const requested = queryParam(url.searchParams, "path");
    const target = requested === void 0 ? process.env["USERPROFILE"] ?? process.env["HOME"] ?? process.cwd() : asWorkspace3(requested);
    if (target === void 0) throw new RouteError(400, "path must be absolute");
    const info = await stat9(target).catch(() => void 0);
    if (info === void 0 || !info.isDirectory()) throw new RouteError(404, "not a directory");
    const entries = [];
    for (const entry of await readdir5(target, { withFileTypes: true })) {
      if (entry.isDirectory()) {
        entries.push({ name: entry.name, path: path16.join(target, entry.name) });
        continue;
      }
      if (!entry.isSymbolicLink()) continue;
      const real = await stat9(path16.join(target, entry.name)).catch(() => void 0);
      if (real?.isDirectory() === true) entries.push({ name: entry.name, path: path16.join(target, entry.name) });
    }
    entries.sort((a, b) => a.name.localeCompare(b.name));
    const crumbs = [];
    let cursor = path16.resolve(target);
    for (; ; ) {
      crumbs.unshift({ name: path16.basename(cursor) || cursor, path: cursor });
      const parent = path16.dirname(cursor);
      if (parent === cursor) break;
      cursor = parent;
    }
    const payload = {
      path: path16.resolve(target),
      crumbs,
      entries,
      hasSkill: existsSync2(path16.join(target, "SKILL.md"))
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
    requireSkills();
    const body = await readJsonBody(request, JSON_BODY_MAX);
    if (body === null) throw new RouteError(400, "invalid JSON body");
    const { name: name2, path: skillPath, enabled } = body;
    if (typeof enabled !== "boolean") throw new RouteError(400, "expected { name, path, enabled }");
    const workspace = await resolveWorkspace3(deps, body["workspace"]);
    const skill = await requireSkill(workspace, String(name2), skillPath);
    if (!skill.fileWritable || skill.path === null) throw new RouteError(400, "this skill has no writable file");
    const text2 = await readFile8(skill.path, "utf8");
    await writeFile2(skill.path, withModelInvocation(text2, enabled), "utf8");
    deps.invalidate();
    writeJson(response, 200, { ok: true, name: skill.name, path: skill.path, enabled });
  });
  const setOverride = wrap(async (request, response) => {
    requireSkills();
    const body = await readJsonBody(request, JSON_BODY_MAX);
    if (body === null) throw new RouteError(400, "invalid JSON body");
    const { name: name2, override } = body;
    if (!isSkillName(String(name2))) throw new RouteError(400, "name must be kebab-case");
    if (override !== "enabled" && override !== "disabled" && override !== "default") {
      throw new RouteError(400, "expected override: 'enabled' | 'disabled' | 'default'");
    }
    const workspace = await resolveWorkspace3(deps, body["workspace"]);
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
    requireSkills();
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
    const workspace = await resolveWorkspace3(deps, body["workspace"]);
    const root = destinationRoot({
      target,
      workspaceRoot: workspace,
      dshHome: deps.dshHome,
      agentsHome: deps.agentsHome,
      home
    });
    const directory = path16.join(root, String(name2));
    if (existsSync2(directory)) throw new RouteError(409, `skill '${String(name2)}' already exists`);
    await mkdir4(directory, { recursive: true });
    const data = { name: name2, description: description.trim() };
    if (typeof whenToUse === "string" && whenToUse.trim() !== "") data["whenToUse"] = whenToUse.trim();
    const text2 = serializeFrontmatter({
      data,
      body: bodyText === "" ? `# ${String(name2)}

${description.trim()}
` : bodyText,
      hasFrontmatter: true
    });
    const filePath = path16.join(directory, "SKILL.md");
    await writeFile2(filePath, text2, "utf8");
    deps.invalidate();
    writeJson(response, 200, { ok: true, name: name2, path: filePath, root });
  });
  const update = wrap(async (request, response) => {
    requireSkills();
    const body = await readJsonBody(request, JSON_BODY_MAX);
    if (body === null) throw new RouteError(400, "invalid JSON body");
    const { name: name2, description, whenToUse, content } = body;
    if (typeof description !== "string" || description.trim() === "") throw new RouteError(400, "description is required");
    const bodyText = typeof content === "string" ? content : "";
    if (bodyText.length > CONTENT_MAX) throw new RouteError(400, `content exceeds ${CONTENT_MAX} bytes`);
    const workspace = await resolveWorkspace3(deps, body["workspace"]);
    const skill = await requireSkill(workspace, String(name2), body["path"]);
    if (!skill.fileWritable || skill.path === null) throw new RouteError(400, "this skill file cannot be edited");
    const parsed = parseFrontmatter(await readFile8(skill.path, "utf8"));
    const data = { ...parsed.data, name: skill.name, description: description.trim() };
    if (typeof whenToUse === "string" && whenToUse.trim() !== "") data["whenToUse"] = whenToUse.trim();
    else delete data["whenToUse"];
    await writeFile2(skill.path, serializeFrontmatter({ data, body: bodyText, hasFrontmatter: true }), "utf8");
    deps.invalidate();
    writeJson(response, 200, { ok: true, name: skill.name, path: skill.path });
  });
  const remove = wrap(async (request, response) => {
    requireSkills();
    const body = await readJsonBody(request, JSON_BODY_MAX);
    if (body === null) throw new RouteError(400, "invalid JSON body");
    const { name: name2 } = body;
    const workspace = await resolveWorkspace3(deps, body["workspace"]);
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
    const trash = path16.join(path16.dirname(target), ".trash");
    await mkdir4(trash, { recursive: true });
    const stamp = (/* @__PURE__ */ new Date()).toISOString().replace(/[:.]/g, "-");
    const moved = path16.join(trash, `${skill.name}-${stamp}`);
    await rename3(target, moved);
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
    requireSkills();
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
      throw new RouteError(400, messageOf3(error));
    }
    const payload = {
      skills: scan.skills,
      warnings: scan.warnings,
      source: scan.source
    };
    writeJson(response, 200, payload);
  });
  const install = wrap(async (request, response) => {
    requireSkills();
    await deps.settingsReady;
    const body = await readJsonBody(request, INSTALL_BODY_MAX);
    if (body === null) throw new RouteError(400, "invalid JSON body, or the archive exceeds the size limit");
    const { target, sourceType } = body;
    if (target !== "global" && target !== "workspace") throw new RouteError(400, "target must be 'global' or 'workspace'");
    if (sourceType !== "github" && sourceType !== "folder" && sourceType !== "zip") {
      throw new RouteError(400, "sourceType must be 'github', 'folder' or 'zip'");
    }
    const workspace = await resolveWorkspace3(deps, body["workspace"]);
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
      throw new RouteError(400, messageOf3(error));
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
        const root = path16.resolve(folderPath);
        const relative = sourcePath === "" || sourcePath === "." ? "" : sourcePath;
        return relative === "" ? root : path16.join(root, relative);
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
        throw new RouteError(400, messageOf3(error));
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

// src/host/rules/catalog.ts
import { lstat as lstat5, readFile as readFile9, stat as stat11 } from "node:fs/promises";
import path19 from "node:path";

// src/host/rules/discover.ts
import { lstat as lstat4, readdir as readdir6, stat as stat10 } from "node:fs/promises";
import { homedir as homedir2 } from "node:os";
import path17 from "node:path";
function describeError3(error) {
  return error instanceof Error ? error.message : String(error);
}
function isMissing5(error) {
  if (typeof error !== "object" || error === null) return false;
  const code = error.code;
  return code === "ENOENT" || code === "ENOTDIR";
}
async function exists(target) {
  try {
    await lstat4(target);
    return true;
  } catch {
    return false;
  }
}
async function isDirectory4(target) {
  try {
    return (await stat10(target)).isDirectory();
  } catch {
    return false;
  }
}
async function isFile2(target) {
  try {
    return (await stat10(target)).isFile();
  } catch {
    return false;
  }
}
function posix(value) {
  return value.split(path17.sep).join("/");
}
function displayPathOf(filePath, projectRoot) {
  if (projectRoot !== null) {
    const relative = path17.relative(projectRoot, filePath);
    if (relative !== "" && !relative.startsWith("..") && !path17.isAbsolute(relative)) return posix(relative);
  }
  const home = homedir2();
  const fromHome = path17.relative(home, filePath);
  if (fromHome !== "" && !fromHome.startsWith("..") && !path17.isAbsolute(fromHome)) return `~/${posix(fromHome)}`;
  return posix(filePath);
}
async function findGitRoot(cwd) {
  let cursor = path17.resolve(cwd);
  for (; ; ) {
    if (await exists(path17.join(cursor, ".git"))) return cursor;
    const parent = path17.dirname(cursor);
    if (parent === cursor) return null;
    cursor = parent;
  }
}
function chainOf(projectRoot, cwd) {
  const target = path17.resolve(cwd);
  if (projectRoot === null) return [target];
  const root = path17.resolve(projectRoot);
  const relative = path17.relative(root, target);
  if (relative.startsWith("..") || path17.isAbsolute(relative)) return [target];
  const chain = [root];
  let cursor = root;
  for (const segment of relative.split(path17.sep)) {
    if (segment === "" || segment === ".") continue;
    cursor = path17.join(cursor, segment);
    chain.push(cursor);
  }
  return chain;
}
function ancestorsOfTouched(projectRoot, filePath) {
  if (projectRoot === null) return [];
  const root = path17.resolve(projectRoot);
  const start = path17.dirname(path17.resolve(filePath));
  const relative = path17.relative(root, start);
  if (relative.startsWith("..") || path17.isAbsolute(relative)) return [];
  const dirs = [];
  let cursor = start;
  for (; ; ) {
    dirs.push(cursor);
    if (cursor === root) break;
    const parent = path17.dirname(cursor);
    if (parent === cursor) break;
    cursor = parent;
  }
  return dirs;
}
async function readRulesDir(rulesDir, level) {
  let entries;
  try {
    entries = await readdir6(rulesDir, { withFileTypes: true });
  } catch (error) {
    if (!isMissing5(error)) throw error;
    return [];
  }
  const files = [];
  const directories = [];
  for (const entry of entries) {
    if (entry.name.startsWith(".") || entry.name === RULES_TRASH_DIR) continue;
    const full = path17.join(rulesDir, entry.name);
    if (entry.isDirectory()) directories.push(full);
    else if (entry.isSymbolicLink()) {
      if (await isDirectory4(full)) directories.push(full);
      else if (/\.md$/i.test(entry.name) && await isFile2(full)) files.push(full);
    } else if (entry.isFile() && /\.md$/i.test(entry.name)) files.push(full);
  }
  files.sort((a, b) => a.localeCompare(b));
  directories.sort((a, b) => a.localeCompare(b));
  for (const directory of directories) {
    if (level >= RULES_MAX_NESTING) continue;
    files.push(...await readRulesDir(directory, level + 1));
  }
  return files;
}
async function refOf(filePath, scopeDir, origin, activation, projectRoot) {
  let linked = false;
  try {
    linked = (await lstat4(filePath)).isSymbolicLink();
  } catch {
  }
  return {
    path: filePath,
    scopeDir,
    origin,
    activation,
    displayPath: displayPathOf(filePath, projectRoot),
    linked
  };
}
async function projectRulesIn(directory, activation, projectRoot) {
  const refs = [];
  const rulesDir = path17.join(directory, RULES_PROJECT_DIR, RULES_DIR_NAME);
  for (const filePath of await readRulesDir(rulesDir, 0)) {
    refs.push(await refOf(filePath, directory, "project", activation, projectRoot));
  }
  for (const name2 of RULES_SINGLE_FILES) {
    const filePath = path17.join(directory, name2);
    if (!await isFile2(filePath)) continue;
    refs.push(await refOf(filePath, directory, "project", activation, projectRoot));
  }
  return refs;
}
async function globalRulesIn(globalDir) {
  const refs = [];
  for (const filePath of await readRulesDir(globalDir, 0)) {
    refs.push(await refOf(filePath, globalDir, "global", "chain", null));
  }
  return refs;
}
async function discoverRules(options) {
  const warnings = [];
  const refs = [];
  try {
    refs.push(...await globalRulesIn(options.globalDir));
  } catch (error) {
    warnings.push(`Cannot read the global rules directory ${options.globalDir}: ${describeError3(error)}`);
  }
  const projectRoot = await findGitRoot(options.cwd);
  const chain = chainOf(projectRoot, options.cwd);
  const inChain = new Set(chain.map((dir) => path17.resolve(dir)));
  for (const directory of chain) {
    try {
      refs.push(...await projectRulesIn(directory, "chain", projectRoot));
    } catch (error) {
      warnings.push(`Cannot read the rules of ${directory}: ${describeError3(error)}`);
    }
  }
  const touchedCandidates = /* @__PURE__ */ new Set();
  for (const touchedPath of options.touchedPaths ?? []) {
    const absolute = path17.resolve(touchedPath);
    touchedCandidates.add(absolute);
    touchedCandidates.add(path17.dirname(absolute));
    for (const dir of ancestorsOfTouched(projectRoot, absolute)) touchedCandidates.add(dir);
  }
  const touched = [...touchedCandidates].filter((dir) => !inChain.has(dir)).sort((a, b) => {
    const depth = a.split(path17.sep).length - b.split(path17.sep).length;
    return depth === 0 ? a.localeCompare(b) : depth;
  });
  for (const directory of touched) {
    try {
      refs.push(...await projectRulesIn(directory, "touched", projectRoot));
    } catch (error) {
      warnings.push(`Cannot read the rules of ${directory}: ${describeError3(error)}`);
    }
  }
  return { refs, projectRoot, warnings };
}

// src/host/rules/parse.ts
import { createHash } from "node:crypto";
import path18 from "node:path";
function slugOfFile(filePath) {
  const stem = path18.basename(filePath, path18.extname(filePath));
  const slug = stem.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  return slug === "" ? "rule" : slug;
}
function modeOf(data, origin) {
  if (origin === "global") return { mode: "always", warning: null };
  const raw = data[RULE_ALWAYS_APPLY_KEY];
  const present = raw !== void 0 && raw !== "";
  const always = parseBoolean(data[RULE_ALWAYS_APPLY_KEY]);
  if (present && always === void 0) {
    return {
      mode: null,
      warning: `\`${RULE_ALWAYS_APPLY_KEY}\` must be true or false; the rule is ignored until it is fixed`
    };
  }
  if (always !== false) return { mode: "always", warning: null };
  const description = typeof data[RULE_DESCRIPTION_KEY] === "string" ? data[RULE_DESCRIPTION_KEY].trim() : "";
  return { mode: description === "" ? "manual" : "smart", warning: null };
}
function digestOf(name2, mode, description, body) {
  return createHash("sha1").update(`${name2}
${mode}
${description}
${body}`).digest("hex");
}
function parseRuleDocument(filePath, text2, origin) {
  const parsed = parseFrontmatter(text2);
  const warnings = [];
  const rawName = parsed.data[RULE_NAME_KEY];
  const declared = typeof rawName === "string" ? rawName.trim() : "";
  let name2 = slugOfFile(filePath);
  if (declared !== "") {
    if (isRuleName(declared)) name2 = declared;
    else warnings.push(`\`${RULE_NAME_KEY}\` must be kebab-case; using "${name2}" from the file name`);
  }
  const decided = modeOf(parsed.data, origin);
  if (decided.warning !== null) warnings.push(decided.warning);
  const invalid = decided.mode === null;
  const mode = decided.mode ?? "always";
  const description = typeof parsed.data[RULE_DESCRIPTION_KEY] === "string" ? parsed.data[RULE_DESCRIPTION_KEY].trim() : "";
  const body = parsed.body.trim();
  return {
    name: name2,
    mode,
    description,
    body,
    bytes: Buffer.byteLength(body, "utf8"),
    digest: digestOf(name2, mode, description, body),
    invalid,
    problem: decided.warning,
    disabled: parseBoolean(parsed.data[RULE_DISABLED_KEY]) === true,
    frontmatter: rawFrontmatterOf(text2),
    data: parsed.data,
    hasFrontmatter: parsed.hasFrontmatter,
    warnings
  };
}
function rawFrontmatterOf(text2) {
  const lines = String(text2 ?? "").replace(/^\uFEFF/, "").split(/\r?\n/);
  if (lines[0] === void 0 || lines[0].trim() !== "---") return "";
  for (let index = 1; index < lines.length; index += 1) {
    if (lines[index].trim() === "---") return lines.slice(1, index).join("\n");
  }
  return "";
}

// src/host/rules/catalog.ts
function describeError4(error) {
  return error instanceof Error ? error.message : String(error);
}
async function loadOne(ref, projectRoot) {
  let text2;
  try {
    const info = await stat11(ref.path);
    if (info.size > RULES_FILE_MAX_BYTES) {
      return { rule: null, warning: `Skipping ${ref.path}: larger than ${RULES_FILE_MAX_BYTES} bytes` };
    }
    text2 = await readFile9(ref.path, "utf8");
  } catch (error) {
    return { rule: null, warning: `Cannot read ${ref.path}: ${describeError4(error)}` };
  }
  const parsed = parseRuleDocument(ref.path, text2, ref.origin);
  const row = {
    name: parsed.name,
    duplicate: false,
    shadowedBy: null,
    mode: parsed.mode,
    invalid: parsed.invalid,
    problem: parsed.problem,
    description: parsed.description,
    origin: ref.origin,
    activation: ref.activation,
    scopeDir: ref.scopeDir,
    projectRoot,
    path: ref.path,
    displayPath: ref.displayPath,
    bytes: parsed.bytes,
    writable: true,
    linked: ref.linked || await lstat5(ref.path).then((info) => info.isSymbolicLink(), () => false),
    globalEnabled: !parsed.disabled,
    override: "default",
    effectiveEnabled: !parsed.invalid
  };
  return { rule: { ref, parsed, row }, warning: null };
}
function depthOf(scopeDir, projectRoot) {
  if (projectRoot === null) return 0;
  const relative = path19.relative(projectRoot, scopeDir);
  if (relative === "" || relative.startsWith("..") || path19.isAbsolute(relative)) return 0;
  return relative.split(path19.sep).filter((segment) => segment !== "").length;
}
function outranks(a, b, projectRoot) {
  const aGlobal = a.rule.ref.origin === "global";
  const bGlobal = b.rule.ref.origin === "global";
  if (aGlobal !== bGlobal) return !aGlobal;
  if (!aGlobal) {
    const aDepth = depthOf(a.rule.ref.scopeDir, projectRoot);
    const bDepth = depthOf(b.rule.ref.scopeDir, projectRoot);
    if (aDepth !== bDepth) return aDepth > bDepth;
  }
  if (a.rule.ref.scopeDir === b.rule.ref.scopeDir) return a.index < b.index;
  return a.index > b.index;
}
async function readRules(options) {
  const discovered = await discoverRules(options);
  const warnings = [...discovered.warnings];
  const loaded = [];
  for (const ref of discovered.refs) {
    const { rule, warning } = await loadOne(ref, discovered.projectRoot);
    if (warning !== null) warnings.push(warning);
    if (rule !== null) loaded.push(rule);
  }
  const byName = /* @__PURE__ */ new Map();
  loaded.forEach((rule, index) => {
    const group = byName.get(rule.parsed.name);
    if (group === void 0) byName.set(rule.parsed.name, [{ rule, index }]);
    else group.push({ rule, index });
  });
  const shadowedByPath = /* @__PURE__ */ new Map();
  for (const [name2, group] of byName) {
    if (group.length <= 1) continue;
    const paths = group.map((entry) => entry.rule.ref.displayPath);
    const usable = group.filter((entry) => !entry.rule.parsed.invalid);
    let winner;
    for (const entry of usable) {
      if (winner === void 0 || outranks(entry, winner, discovered.projectRoot)) winner = entry;
    }
    for (const entry of group) {
      shadowedByPath.set(
        entry.rule.ref.path,
        entry === winner ? null : winner?.rule.ref.displayPath ?? null
      );
    }
    warnings.push(
      `"${name2}" is declared by ${paths.join(" and ")}; ${winner === void 0 ? "no declaration is applied because each is invalid" : `using ${winner.rule.ref.displayPath}`}`
    );
    const layers = /* @__PURE__ */ new Map();
    for (const entry of group) {
      const list = layers.get(entry.rule.ref.scopeDir);
      if (list === void 0) layers.set(entry.rule.ref.scopeDir, [entry]);
      else list.push(entry);
    }
    for (const [scopeDir, entries] of layers) {
      if (entries.length <= 1) continue;
      const sameLayerWinner = winner !== void 0 && entries.includes(winner) ? winner.rule.ref.displayPath : entries[0]?.rule.ref.displayPath;
      warnings.push(
        `"${name2}" has more than one file in layer ${scopeDir}: ${entries.map((entry) => entry.rule.ref.displayPath).join(", ")}; using ${sameLayerWinner}`
      );
    }
  }
  const paused = options.paused === true;
  const rules = loaded.map((rule) => {
    const duplicate = (byName.get(rule.parsed.name)?.length ?? 0) > 1;
    const shadowedBy = shadowedByPath.get(rule.ref.path) ?? null;
    const rawOverride = paused ? void 0 : options.overrideOf?.(rule.parsed.name);
    const override = rawOverride ?? "default";
    const globalEnabled = !rule.parsed.disabled;
    const layered = override === "enabled" ? true : override === "disabled" ? false : globalEnabled;
    const effectiveEnabled = !rule.parsed.invalid && shadowedBy === null && layered;
    return {
      ...rule,
      row: {
        ...rule.row,
        duplicate,
        shadowedBy,
        globalEnabled,
        override,
        effectiveEnabled,
        paused
      }
    };
  });
  for (const rule of rules) {
    for (const warning of rule.parsed.warnings) {
      warnings.push(`${rule.ref.displayPath}: ${warning}`);
    }
  }
  return { rules, projectRoot: discovered.projectRoot, warnings, cwd: options.cwd };
}
function findRule(rules, name2) {
  return rules.find(
    (rule) => rule.parsed.name === name2 && !rule.parsed.invalid && rule.row.shadowedBy === null && rule.row.effectiveEnabled !== false
  );
}

// src/host/rules/inject.ts
import { randomUUID } from "node:crypto";
import { stat as stat12 } from "node:fs/promises";
import path20 from "node:path";

// src/host/rules/render.ts
var OPEN = "<system-reminder>";
var CLOSE = "</system-reminder>";
var RULES_INTRO = "The following rules may be relevant to your work. More specific rules take precedence over broader ones. They do not override system, developer, or direct user instructions.";
function byteLength(value) {
  return Buffer.byteLength(value, "utf8");
}
function truncateUtf8(value, maxBytes) {
  const bytes = Buffer.from(value, "utf8");
  if (bytes.length <= maxBytes) return value;
  let end = Math.max(0, Math.trunc(maxBytes));
  while (end > 0 && (bytes.readUInt8(end) & 192) === 128) end -= 1;
  return bytes.subarray(0, end).toString("utf8");
}
function escapeBody(body) {
  return body.replaceAll(CLOSE, "<\\/system-reminder>");
}
function clipDescription(description) {
  const text2 = description.replace(/\s+/g, " ").trim();
  return text2.length <= RULES_DESCRIPTION_MAX ? text2 : `${text2.slice(0, RULES_DESCRIPTION_MAX - 1)}\u2026`;
}
function sectionText(entry) {
  const head = `Rules from: ${entry.displayPath}`;
  if (!entry.changed) return `${head}

${entry.body}`;
  return `${head}

This file changed after it was loaded. Use the following content instead of the previously loaded rules from this file.

` + entry.body;
}
function catalogText(listed) {
  if (listed.length === 0) return "";
  const lines = listed.map((item) => `- \`${item.name}\` \u2014 ${clipDescription(item.description)}`);
  return [
    `Available rules, not loaded yet. When one of these matches the task, load its full text with the \`${RULES_TOOL_NAME}\` tool:`,
    ...lines
  ].join("\n");
}
function removedText(paths) {
  if (paths.length === 0) return "";
  return paths.map((displayPath) => `Rules removed: ${displayPath}

The rules from this file no longer apply.`).join("\n\n");
}
function markerText(budgetBytes, omitted, truncated) {
  if (omitted.length === 0 && truncated.length === 0) return "";
  const parts = [];
  if (omitted.length > 0) parts.push(`omitted ${omitted.map((entry) => entry.displayPath).join(", ")}`);
  if (truncated.length > 0) {
    parts.push(`truncated ${truncated.map((item) => `${item.entry.displayPath} from ${item.originalBytes} to ${item.includedBytes} bytes`).join(", ")}`);
  }
  return `Rule budget ${budgetBytes} bytes: ${parts.join("; ")}`;
}
function assemble(parts) {
  const blocks = [
    markerText(parts.budgetBytes, parts.omitted, parts.truncated),
    RULES_INTRO,
    ...parts.entries.map(sectionText),
    catalogText(parts.listed),
    removedText(parts.removed)
  ].filter((block) => block !== "");
  return [OPEN, escapeBody(blocks.join("\n\n")), CLOSE].join("\n");
}
function budgetDisabled(budgetBytes) {
  return budgetBytes <= 0 || !Number.isFinite(budgetBytes);
}
function renderRuleFrame(input) {
  if (budgetDisabled(input.budgetBytes)) return { text: "", omitted: [], truncated: [] };
  const entries = [...input.entries];
  const omitted = [];
  let truncated = [];
  for (; ; ) {
    const text2 = assemble({
      entries,
      listed: input.listed,
      removed: input.removed,
      omitted,
      truncated,
      budgetBytes: input.budgetBytes
    });
    if (byteLength(text2) <= input.budgetBytes) {
      return {
        text: text2,
        omitted: omitted.map((entry) => entry.name),
        truncated: truncated.map((item) => ({
          name: item.entry.name,
          originalBytes: item.originalBytes,
          includedBytes: item.includedBytes
        }))
      };
    }
    if (entries.length > 1) {
      omitted.push(entries.shift());
      continue;
    }
    const only = entries[0];
    if (only !== void 0) {
      const originalBytes = byteLength(only.body);
      let low = 0;
      let high = originalBytes;
      let best = "";
      while (low <= high) {
        const mid = Math.floor((low + high) / 2);
        const candidate = truncateUtf8(only.body, mid);
        const probe = assemble({
          entries: [{ ...only, body: candidate }],
          listed: input.listed,
          removed: input.removed,
          omitted,
          truncated: [{ entry: only, originalBytes, includedBytes: byteLength(candidate) }],
          budgetBytes: input.budgetBytes
        });
        if (byteLength(probe) <= input.budgetBytes) {
          best = candidate;
          low = mid + 1;
        } else {
          high = mid - 1;
        }
      }
      if (best !== "") {
        entries[0] = { ...only, body: best };
        truncated = [{ entry: only, originalBytes, includedBytes: byteLength(best) }];
        continue;
      }
      omitted.push(entries.shift());
      continue;
    }
    return {
      text: truncateUtf8(text2, input.budgetBytes),
      omitted: omitted.map((entry) => entry.name),
      truncated: truncated.map((item) => ({
        name: item.entry.name,
        originalBytes: item.originalBytes,
        includedBytes: item.includedBytes
      }))
    };
  }
}
function renderLoadedRule(entry) {
  return [OPEN, escapeBody([RULES_INTRO, sectionText(entry)].join("\n\n")), CLOSE].join("\n");
}

// src/host/rules/inject.ts
var FILE_TOUCH_TOOLS = /* @__PURE__ */ new Set(["read", "write", "edit"]);
var MENTION_SCAN_LIMIT = 40;
function describeError5(error) {
  return error instanceof Error ? error.message : String(error);
}
function textOf(message) {
  if (typeof message !== "object" || message === null) return "";
  const content = message.content;
  if (!Array.isArray(content)) return "";
  return content.map((block) => typeof block === "object" && block !== null && block.type === "text" ? String(block.text ?? "") : "").join("\n");
}
function ruleMessage(text2, names) {
  return {
    id: randomUUID(),
    role: "user",
    content: [{ type: "text", text: text2 }],
    source: { kind: RULES_SOURCE_KIND, form: "instructions", rules: [...names] }
  };
}
function pathTokens(text2) {
  const tokens = [];
  const seen = /* @__PURE__ */ new Set();
  for (const match of text2.matchAll(/[^\s"'`()<>[\],;:]+[\\/][^\s"'`()<>[\],;:]*/g)) {
    const token = match[0];
    if (token === void 0 || seen.has(token)) continue;
    seen.add(token);
    tokens.push(token);
    if (tokens.length >= MENTION_SCAN_LIMIT) break;
  }
  return tokens;
}
function createRuleInjector(deps) {
  const states = /* @__PURE__ */ new WeakMap();
  const budget = deps.budgetBytes ?? RULES_BUDGET_BYTES;
  const stateOf = (agent) => {
    const existing = states.get(agent);
    if (existing !== void 0) return existing;
    const created = {
      cwd: deps.cwdOf(agent),
      touchedPaths: /* @__PURE__ */ new Set(),
      visible: /* @__PURE__ */ new Map(),
      listed: /* @__PURE__ */ new Map(),
      loaded: /* @__PURE__ */ new Set()
    };
    states.set(agent, created);
    return created;
  };
  const absorbMentions = async (state, text2) => {
    const tokens = pathTokens(text2);
    if (tokens.length === 0) return;
    await Promise.all(tokens.map(async (token) => {
      const resolved = path20.resolve(state.cwd, token);
      const info = await stat12(resolved).catch(() => void 0);
      if (info === void 0) return;
      state.touchedPaths.add(info.isDirectory() ? resolved : path20.dirname(resolved));
    }));
  };
  return {
    async preStep(payload, next) {
      const decision = await next();
      if (decision.kind === "reject" || !deps.enabled() || payload.signal.aborted) return decision;
      const state = stateOf(payload.agent);
      const cwd = deps.cwdOf(payload.agent);
      if (cwd !== state.cwd) {
        state.cwd = cwd;
        state.visible.clear();
        state.listed.clear();
        state.loaded.clear();
        state.touchedPaths.clear();
      }
      const text2 = [...payload.messages, ...decision.messages].map(textOf).join("\n");
      const mentions = ruleMentionsIn(text2);
      const scopeOff = deps.paused?.(state.cwd) === true;
      const touchedBefore = state.touchedPaths.size;
      try {
        await absorbMentions(state, text2);
      } catch (error) {
        deps.warn(`skill-manager: rule mention scan failed: ${describeError5(error)}`);
      }
      if (payload.step > 1 && mentions.length === 0 && state.touchedPaths.size === touchedBefore && (state.visible.size > 0 || state.listed.size > 0)) return decision;
      let rules;
      try {
        rules = (await readRules({
          globalDir: deps.globalDir,
          cwd: state.cwd,
          touchedPaths: [...state.touchedPaths],
          ...deps.overrideOf === void 0 ? {} : { overrideOf: (name2) => deps.overrideOf?.(state.cwd, name2) },
          paused: scopeOff
        })).rules;
      } catch (error) {
        deps.warn(`skill-manager: cannot read rules: ${describeError5(error)}`);
        return decision;
      }
      const mentioned = new Set(mentions);
      const entries = [];
      const listed = [];
      for (const rule of rules) {
        const name2 = rule.parsed.name;
        if (rule.parsed.invalid || rule.row.shadowedBy !== null || rule.row.effectiveEnabled === false) continue;
        const forced = mentioned.has(name2);
        if (forced || rule.parsed.mode === "always") {
          const previous = state.visible.get(rule.ref.path);
          if (previous?.digest === rule.parsed.digest) continue;
          entries.push({
            name: name2,
            displayPath: rule.ref.displayPath,
            changed: previous !== void 0,
            body: rule.parsed.body
          });
          continue;
        }
        if (rule.parsed.mode === "smart" && !state.loaded.has(name2) && state.listed.get(name2) !== rule.parsed.description) {
          listed.push({ name: name2, description: rule.parsed.description });
        }
      }
      const inScope = new Set(
        rules.filter(
          (rule) => !rule.parsed.invalid && rule.row.shadowedBy === null && rule.row.effectiveEnabled !== false
        ).map((rule) => rule.ref.path)
      );
      const removed = [];
      for (const [rulePath, seen] of state.visible) {
        if (inScope.has(rulePath)) continue;
        removed.push(seen.displayPath);
        state.visible.delete(rulePath);
      }
      if (entries.length === 0 && listed.length === 0 && removed.length === 0) return decision;
      const frame = renderRuleFrame({ entries, listed, removed, budgetBytes: budget });
      if (frame.text === "") return decision;
      const dropped = new Set(frame.omitted);
      for (const entry of entries) {
        if (dropped.has(entry.name)) continue;
        const rule = findRule(rules, entry.name);
        if (rule === void 0) continue;
        state.visible.set(rule.ref.path, { digest: rule.parsed.digest, displayPath: rule.ref.displayPath });
        state.listed.delete(rule.parsed.name);
      }
      for (const item of listed) state.listed.set(item.name, item.description);
      const names = [...entries.map((entry) => entry.name), ...listed.map((item) => item.name)];
      return { ...decision, messages: [...decision.messages, ruleMessage(frame.text, names)] };
    },
    toolResult(exec, result) {
      if (result.isError === true || exec.agent === void 0) return;
      if (!FILE_TOUCH_TOOLS.has(exec.name)) return;
      if (typeof exec.arguments !== "object" || exec.arguments === null) return;
      const raw = exec.arguments.file_path;
      if (typeof raw !== "string" || raw.trim() === "") return;
      const state = states.get(exec.agent);
      if (state === void 0) return;
      state.touchedPaths.add(path20.resolve(state.cwd, raw.trim()));
    },
    markLoaded(agent, name2) {
      const state = states.get(agent);
      if (state === void 0) return;
      state.loaded.add(name2);
      state.listed.delete(name2);
    },
    async loadFor(agent, name2) {
      const state = stateOf(agent);
      const read = await readRules({
        globalDir: deps.globalDir,
        cwd: state.cwd,
        touchedPaths: [...state.touchedPaths],
        ...deps.overrideOf === void 0 ? {} : { overrideOf: (name3) => deps.overrideOf?.(state.cwd, name3) },
        paused: deps.paused?.(state.cwd) === true
      });
      return findRule(read.rules, name2);
    },
    async availableFor(agent) {
      const state = stateOf(agent);
      const read = await readRules({
        globalDir: deps.globalDir,
        cwd: state.cwd,
        touchedPaths: [...state.touchedPaths],
        ...deps.overrideOf === void 0 ? {} : { overrideOf: (name2) => deps.overrideOf?.(state.cwd, name2) },
        paused: deps.paused?.(state.cwd) === true
      });
      return read.rules.filter(
        (rule) => !rule.parsed.invalid && rule.row.shadowedBy === null && rule.row.effectiveEnabled !== false && rule.parsed.mode !== "always"
      ).map((rule) => rule.parsed.name);
    },
    forget(agent) {
      states.delete(agent);
    }
  };
}

// src/host/rules/routes.ts
import path22 from "node:path";

// src/shared/rules-types.ts
var RULE_MODES = ["always", "smart", "manual"];
function isRuleMode(value) {
  return typeof value === "string" && RULE_MODES.includes(value);
}

// src/host/rules/store.ts
import { existsSync as existsSync3 } from "node:fs";
import { mkdir as mkdir5, readFile as readFile10, rename as rename4 } from "node:fs/promises";
import path21 from "node:path";

// src/shared/rules-frontmatter.ts
function parseRuleBoolean(value) {
  const text2 = value.trim().toLowerCase();
  if (text2 === "true" || text2 === "yes" || text2 === "on" || text2 === "1") return true;
  if (text2 === "false" || text2 === "no" || text2 === "off" || text2 === "0") return false;
  return void 0;
}
function unquote2(raw) {
  const text2 = raw.trim();
  if (text2.length >= 2) {
    const first = text2[0];
    const last = text2[text2.length - 1];
    if (first === '"' && last === '"' || first === "'" && last === "'") {
      const inner = text2.slice(1, -1);
      return first === '"' ? inner.replace(/\\"/g, '"').replace(/\\\\/g, "\\") : inner.replace(/''/g, "'");
    }
  }
  return text2;
}
function splitLine(line) {
  let quote = null;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (quote !== null) {
      if (ch === "\\" && quote === '"') {
        i += 1;
        continue;
      }
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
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
function readRuleFrontmatter(raw) {
  const values = {};
  const lines = String(raw ?? "").split(/\r?\n/);
  let index = 0;
  while (index < lines.length) {
    const line = lines[index];
    const trimmed = line.trim();
    if (trimmed === "" || trimmed.startsWith("#")) {
      index += 1;
      continue;
    }
    const pair = splitLine(line);
    if (pair === void 0) {
      index += 1;
      continue;
    }
    if (pair.value === "") {
      let cursor = index + 1;
      let nested = false;
      while (cursor < lines.length) {
        const child = lines[cursor];
        if (child.trim() === "") {
          cursor += 1;
          continue;
        }
        if (!/^\s/.test(child)) break;
        nested = true;
        cursor += 1;
      }
      if (nested) {
        index = cursor;
        continue;
      }
      values[pair.key] = "";
      index += 1;
      continue;
    }
    values[pair.key] = unquote2(pair.value);
    index += 1;
  }
  const rawAlwaysApply = values[RULE_ALWAYS_APPLY_KEY];
  const alwaysApplyPresent = rawAlwaysApply !== void 0 && rawAlwaysApply !== "";
  const alwaysApply = alwaysApplyPresent ? parseRuleBoolean(rawAlwaysApply) : void 0;
  const descriptionRaw = values[RULE_DESCRIPTION_KEY];
  const nameRaw = values[RULE_NAME_KEY];
  const disabledRadio = parseRuleBoolean(values[RULE_DISABLED_KEY] ?? "");
  return {
    values,
    alwaysApplyPresent,
    alwaysApply,
    alwaysApplyInvalid: alwaysApplyPresent && alwaysApply === void 0,
    description: descriptionRaw === void 0 ? "" : descriptionRaw.trim(),
    name: nameRaw === void 0 ? "" : nameRaw.trim(),
    disabled: disabledRadio === true
  };
}

// src/host/rules/store.ts
var RuleStoreError = class extends Error {
  code;
  constructor(code, message) {
    super(message);
    this.name = "RuleStoreError";
    this.code = code;
  }
};
async function io2(action, step) {
  try {
    return await step();
  } catch (error) {
    if (error instanceof RuleStoreError) throw error;
    throw new RuleStoreError("io", `${action}: ${error instanceof Error ? error.message : String(error)}`);
  }
}
function assertDraft2(draft) {
  if (!isRuleName(draft.name)) {
    throw new RuleStoreError("invalid", "\u89C4\u5219\u540D\u5B57\u5FC5\u987B\u662F kebab-case\uFF08\u5C0F\u5199\u5B57\u6BCD\u3001\u6570\u5B57\u3001\u8FDE\u5B57\u7B26\uFF09");
  }
  if (draft.body.trim() === "") throw new RuleStoreError("invalid", "\u89C4\u5219\u6B63\u6587\u4E0D\u80FD\u4E3A\u7A7A");
  if (Buffer.byteLength(draft.body, "utf8") > RULES_BODY_MAX) {
    throw new RuleStoreError("invalid", `\u89C4\u5219\u6B63\u6587\u8D85\u8FC7 ${RULES_BODY_MAX} \u5B57\u8282\u4E0A\u9650`);
  }
  if (draft.frontmatter !== void 0) {
    const reading = readRuleFrontmatter(draft.frontmatter);
    if (reading.alwaysApplyInvalid) {
      throw new RuleStoreError(
        "invalid",
        "`alwaysApply` \u53EA\u80FD\u662F true \u6216 false\uFF1B\u8BF7\u6539\u6B63\u540E\u518D\u4FDD\u5B58\uFF08\u89C4\u5219\u672A\u5199\u5165\uFF09"
      );
    }
    if (reading.name !== "" && reading.name !== draft.name) {
      throw new RuleStoreError("invalid", `frontmatter \u91CC\u7684 name \u5FC5\u987B\u4E0E\u89C4\u5219\u540D\u4E00\u81F4\uFF08\u5F53\u524D\u662F "${reading.name}"\uFF09`);
    }
    return;
  }
  if (draft.mode === "smart" && draft.description.trim() === "") {
    throw new RuleStoreError("invalid", "\u667A\u80FD\u751F\u6548\u7684\u89C4\u5219\u5FC5\u987B\u5199 description\u2014\u2014\u5B83\u662F\u6A21\u578B\u5224\u65AD\u662F\u5426\u76F8\u5173\u7684\u552F\u4E00\u4F9D\u636E");
  }
}
var MANAGED_KEYS = [RULE_NAME_KEY, RULE_ALWAYS_APPLY_KEY, RULE_DESCRIPTION_KEY];
function saveFrontmatter2(draft, existing, scope) {
  if (draft.frontmatter !== void 0) {
    const reading = readRuleFrontmatter(draft.frontmatter);
    return { ...reading.values, [RULE_NAME_KEY]: draft.name };
  }
  if (scope === "global") {
    if (existing === void 0) return null;
    const kept = {};
    for (const [key, value] of Object.entries(existing)) {
      if (MANAGED_KEYS.includes(key)) continue;
      kept[key] = value;
    }
    return Object.keys(kept).length === 0 ? null : kept;
  }
  const data = { ...existing ?? {} };
  for (const key of MANAGED_KEYS) delete data[key];
  data[RULE_NAME_KEY] = draft.name;
  data[RULE_ALWAYS_APPLY_KEY] = draft.mode === "always";
  const description = draft.description.trim();
  if (draft.mode === "smart" && description !== "") data[RULE_DESCRIPTION_KEY] = description;
  return data;
}
function createRuleStore(deps) {
  return {
    async save(draft) {
      assertDraft2(draft);
      let target;
      let scope;
      let existingData;
      const rawFrontmatter = draft.frontmatter;
      if (draft.existingPath !== void 0 && draft.existingPath !== "") {
        const wanted = path21.resolve(draft.existingPath);
        const rules = await deps.read();
        const existing = rules.find((rule) => rule.ref.path === wanted);
        if (existing === void 0) throw new RuleStoreError("not-found", `\u672A\u627E\u5230\u8981\u7F16\u8F91\u7684\u89C4\u5219 ${wanted}`);
        if (existing.parsed.name !== draft.name) {
          throw new RuleStoreError("invalid", "\u4E0D\u80FD\u901A\u8FC7\u7F16\u8F91\u4FEE\u6539\u89C4\u5219\u540D\u5B57\uFF1B\u8BF7\u65B0\u5EFA\u4E00\u4E2A\u518D\u5220\u9664\u65E7\u7684");
        }
        if (!existing.row.writable) throw new RuleStoreError("invalid", "\u8FD9\u4E2A\u89C4\u5219\u6587\u4EF6\u4E0D\u80FD\u5728\u8FD9\u91CC\u7F16\u8F91");
        target = existing.ref.path;
        scope = existing.ref.origin;
        existingData = parseFrontmatter(await io2("read the rule", () => readFile10(target, "utf8"))).data;
      } else {
        scope = draft.scope === "global" ? "global" : "project";
        let layerRoot = deps.workspaceRoot;
        if (scope === "project" && draft.scopeDir !== void 0 && draft.scopeDir !== "") {
          const wanted = path21.resolve(draft.scopeDir);
          const root2 = path21.resolve(deps.workspaceRoot);
          const relative = path21.relative(root2, wanted);
          if (relative.startsWith("..") || path21.isAbsolute(relative)) {
            throw new RuleStoreError("invalid", `\u76EE\u6807\u76EE\u5F55\u5FC5\u987B\u4F4D\u4E8E\u5DE5\u4F5C\u533A\u4E4B\u5185\uFF1A${draft.scopeDir}`);
          }
          layerRoot = wanted;
        }
        const root = scope === "global" ? deps.globalDir : path21.join(layerRoot, RULES_PROJECT_DIR, RULES_DIR_NAME);
        target = path21.join(root, `${draft.name}.md`);
        if (existsSync3(target)) {
          throw new RuleStoreError("conflict", `"${draft.name}" \u5DF2\u5B58\u5728\u4E8E\u76EE\u6807\u76EE\u5F55\uFF1B\u8BF7\u6539\u4E3A\u7F16\u8F91\u5DF2\u6709\u89C4\u5219\uFF0C\u6216\u5148\u5220\u9664\u518D\u65B0\u5EFA`);
        }
        const rules = deps.readLayer === void 0 || scope === "global" ? await deps.read() : await deps.readLayer(layerRoot);
        const ownerRoot = scope === "global" ? deps.globalDir : layerRoot;
        const sameName = rules.find(
          (rule) => rule.parsed.name === draft.name && rule.ref.origin === scope && path21.resolve(rule.ref.scopeDir) === path21.resolve(ownerRoot)
        );
        if (sameName !== void 0) {
          throw new RuleStoreError(
            "conflict",
            `\u540C\u4E00\u76EE\u5F55\u5C42\u5DF2\u6709\u540D\u4E3A "${draft.name}" \u7684\u89C4\u5219\uFF08${sameName.ref.displayPath}\uFF09\uFF1B\u540C\u4E00\u5C42\u4E0D\u5141\u8BB8\u91CD\u540D\uFF0C\u8BF7\u6362\u4E00\u4E2A\u540D\u5B57\u6216\u6539\u4E3A\u7F16\u8F91\u5DF2\u6709\u89C4\u5219`
          );
        }
      }
      const body = `
${draft.body.trim()}
`;
      let text2;
      if (rawFrontmatter !== void 0) {
        const block = rawFrontmatter.replace(/^\s*\n|\s+$/g, "");
        text2 = block === "" ? body : `---
${block}
---
${body}`;
      } else {
        const data = saveFrontmatter2(draft, existingData, scope);
        text2 = data === null ? body : serializeFrontmatter({ data, body, hasFrontmatter: true });
      }
      await io2("create the rules directory", () => mkdir5(path21.dirname(target), { recursive: true }));
      await io2("write the rule", () => writeDocumentAtomic(target, text2));
      return { name: draft.name, path: target, displayPath: path21.basename(target) };
    },
    async setGlobal(filePath, enabled) {
      const wanted = path21.resolve(filePath);
      const rules = await deps.read();
      const existing = rules.find((rule) => rule.ref.path === wanted);
      if (existing === void 0) throw new RuleStoreError("not-found", `\u672A\u627E\u5230\u89C4\u5219 ${wanted}`);
      if (!existing.row.writable) throw new RuleStoreError("invalid", "\u8FD9\u4E2A\u89C4\u5219\u6587\u4EF6\u4E0D\u80FD\u5728\u8FD9\u91CC\u7F16\u8F91");
      const text2 = await io2("read the rule", () => readFile10(wanted, "utf8"));
      const parsed = parseFrontmatter(text2);
      const data = { ...parsed.data };
      if (enabled) delete data[RULE_DISABLED_KEY];
      else data[RULE_DISABLED_KEY] = true;
      const next = serializeFrontmatter({ data, body: parsed.body, hasFrontmatter: true });
      await io2("write the rule", () => writeDocumentAtomic(wanted, next));
      return { name: existing.parsed.name, path: wanted, enabled };
    },
    async remove(filePath) {
      const wanted = path21.resolve(filePath);
      const rules = await deps.read();
      const existing = rules.find((rule) => rule.ref.path === wanted);
      if (existing === void 0) throw new RuleStoreError("not-found", `\u672A\u627E\u5230\u8981\u5220\u9664\u7684\u89C4\u5219 ${wanted}`);
      if (!existing.row.writable) throw new RuleStoreError("invalid", "\u8FD9\u4E2A\u89C4\u5219\u6587\u4EF6\u4E0D\u80FD\u5728\u8FD9\u91CC\u5220\u9664");
      const trash = path21.join(path21.dirname(wanted), RULES_TRASH_DIR);
      await io2("create the trash directory", () => mkdir5(trash, { recursive: true }));
      const stamp = (/* @__PURE__ */ new Date()).toISOString().replace(/[:.]/g, "-");
      const moved = path21.join(trash, `${path21.basename(wanted, ".md")}-${stamp}.md`);
      await io2("move the rule to trash", () => rename4(wanted, moved));
      return { name: existing.parsed.name, trashed: moved };
    }
  };
}

// src/host/rules/routes.ts
function asWorkspace4(raw) {
  if (typeof raw !== "string" || raw.trim() === "") return void 0;
  const value = raw.trim();
  if (!path22.isAbsolute(value)) return void 0;
  return path22.resolve(value);
}
function statusOf2(error) {
  switch (error.code) {
    case "invalid":
      return 400;
    case "not-found":
      return 404;
    case "conflict":
      return 409;
    default:
      return 500;
  }
}
function createRuleRoutes(deps) {
  const wrap = (handler) => async (request, response) => {
    if (!isLoopbackRequest(request)) {
      writeJson(response, 403, { error: "forbidden: this route only accepts local same-origin requests" });
      return;
    }
    if (deps.enabled !== void 0 && !deps.enabled()) {
      writeJson(response, 403, { error: "the rules module is disabled in settings" });
      return;
    }
    try {
      await handler(request, response, new URL(request.url ?? "/", "http://localhost"));
    } catch (error) {
      if (error instanceof RouteError) {
        writeJson(response, error.status, { error: error.message });
        return;
      }
      deps.warn(error);
      writeJson(response, 500, { error: messageOf3(error) });
    }
  };
  const resolveWorkspace4 = (raw) => asWorkspace4(raw) ?? deps.defaultWorkspace();
  const resolveDirectory = (workspace, session) => {
    const explicit = asWorkspace4(workspace);
    if (explicit !== void 0) return explicit;
    if (typeof session === "string" && session !== "" && deps.cwdOfSession !== void 0) {
      const fromSession = deps.cwdOfSession(session);
      if (fromSession !== null && fromSession !== "") return fromSession;
    }
    return deps.defaultWorkspace();
  };
  const list = wrap(async (_request, response, url) => {
    await deps.lifecycle?.run();
    const workspace = resolveDirectory(
      queryParam(url.searchParams, "workspace"),
      queryParam(url.searchParams, "session")
    );
    const read2 = await deps.read(workspace);
    const payload = {
      workspace,
      rules: read2.rules.map((rule) => rule.row),
      warnings: read2.warnings,
      globalDir: deps.globalDir,
      projectRoot: read2.projectRoot,
      totalBytes: read2.rules.reduce((sum, rule) => sum + rule.row.bytes, 0),
      budgetBytes: deps.budgetBytes ?? RULES_BUDGET_BYTES,
      injectionReady: deps.injectionReady(),
      injectionNotes: deps.injectionNotes(),
      loaderReady: deps.loaderReady(),
      loaderNotes: deps.loaderNotes(),
      ...deps.lifecycle === void 0 ? {} : { restorable: deps.lifecycle.restorable(await canonicalWorkspaceRoot(workspace)) }
    };
    writeJson(response, 200, payload);
  });
  const read = wrap(async (_request, response, url) => {
    const rulePath = queryParam(url.searchParams, "path");
    if (rulePath === void 0) throw new RouteError(400, "expected ?path=");
    const workspace = resolveWorkspace4(queryParam(url.searchParams, "workspace"));
    const found = (await deps.read(workspace)).rules.find((rule) => rule.ref.path === path22.resolve(rulePath));
    if (found === void 0) throw new RouteError(404, `no rule at "${rulePath}"`);
    const detail = { ...found.row, body: found.parsed.body, frontmatter: found.parsed.frontmatter };
    writeJson(response, 200, detail);
  });
  const save = wrap(async (request, response) => {
    const body = await readJsonBody(request, JSON_BODY_MAX);
    if (body === null) throw new RouteError(400, "invalid JSON body");
    const name2 = String(body["name"] ?? "").trim();
    if (!isRuleName(name2)) throw new RouteError(400, "name must be kebab-case");
    const mode = body["mode"];
    if (!isRuleMode(mode)) throw new RouteError(400, "mode must be 'always', 'smart' or 'manual'");
    const scope = body["scope"];
    if (scope !== void 0 && scope !== "global" && scope !== "project") {
      throw new RouteError(400, "scope must be 'global' or 'project'");
    }
    const rulePath = typeof body["path"] === "string" && body["path"].trim() !== "" ? body["path"].trim() : void 0;
    const scopeDir = typeof body["scopeDir"] === "string" && body["scopeDir"].trim() !== "" ? body["scopeDir"].trim() : void 0;
    try {
      const result = await deps.storeFor(resolveWorkspace4(body["workspace"])).save({
        name: name2,
        mode,
        description: typeof body["description"] === "string" ? body["description"] : "",
        body: String(body["body"] ?? ""),
        ...rulePath === void 0 ? {} : { existingPath: rulePath },
        ...scope === void 0 ? {} : { scope },
        ...scopeDir === void 0 ? {} : { scopeDir },
        ...typeof body["frontmatter"] === "string" ? { frontmatter: body["frontmatter"] } : {}
      });
      writeJson(response, 200, result);
    } catch (error) {
      if (error instanceof RuleStoreError) throw new RouteError(statusOf2(error), error.message);
      throw error;
    }
  });
  const remove = wrap(async (request, response) => {
    const body = await readJsonBody(request, JSON_BODY_MAX);
    if (body === null) throw new RouteError(400, "invalid JSON body");
    const rulePath = body["path"];
    if (typeof rulePath !== "string" || rulePath.trim() === "") throw new RouteError(400, "path is required");
    try {
      writeJson(response, 200, await deps.storeFor(resolveWorkspace4(body["workspace"])).remove(rulePath.trim()));
    } catch (error) {
      if (error instanceof RuleStoreError) throw new RouteError(statusOf2(error), error.message);
      throw error;
    }
  });
  const requireRule = async (rulePath, workspace) => {
    const found = (await deps.read(workspace)).rules.find((rule) => rule.ref.path === path22.resolve(rulePath));
    if (found === void 0) throw new RouteError(404, `no rule at "${rulePath}"`);
    if (found.row.invalid) throw new RouteError(409, `the rule is invalid: ${found.row.problem ?? "cannot be applied"}`);
    return found;
  };
  const setGlobal = wrap(async (request, response) => {
    const body = await readJsonBody(request, JSON_BODY_MAX);
    if (body === null) throw new RouteError(400, "invalid JSON body");
    const rulePath = typeof body["path"] === "string" ? body["path"].trim() : "";
    if (rulePath === "") throw new RouteError(400, "path is required");
    const enabled = body["enabled"];
    if (typeof enabled !== "boolean") throw new RouteError(400, "expected { path, enabled }");
    const workspace = resolveWorkspace4(body["workspace"]);
    const scope = await canonicalWorkspaceRoot(workspace);
    if (deps.lifecycle?.isPaused(scope) === true) {
      throw new RouteError(409, "this workspace has a retired configuration; restore or discard it first");
    }
    const existing = await requireRule(rulePath, workspace);
    try {
      const result = await deps.storeFor(workspace).setGlobal(rulePath, enabled);
      if (deps.overrides !== void 0) {
        await deps.overrides.set(scope, ruleOverrideKey(existing.parsed.name), "default");
      }
      writeJson(response, 200, { ok: true, ...result, workspace });
    } catch (error) {
      if (error instanceof RuleStoreError) throw new RouteError(statusOf2(error), error.message);
      throw error;
    }
  });
  const setOverride = wrap(async (request, response) => {
    const body = await readJsonBody(request, JSON_BODY_MAX);
    if (body === null) throw new RouteError(400, "invalid JSON body");
    const rulePath = typeof body["path"] === "string" ? body["path"].trim() : "";
    if (rulePath === "") throw new RouteError(400, "path is required");
    const override = body["override"];
    if (override !== "enabled" && override !== "disabled" && override !== "default") {
      throw new RouteError(400, "expected override: 'enabled' | 'disabled' | 'default'");
    }
    if (deps.overrides === void 0) throw new RouteError(503, "the override store is unavailable in this composition");
    const workspace = resolveWorkspace4(body["workspace"]);
    const scope = await canonicalWorkspaceRoot(workspace);
    if (deps.lifecycle?.isPaused(scope) === true) {
      throw new RouteError(409, "this workspace has a retired configuration; restore or discard it first");
    }
    const existing = await requireRule(rulePath, workspace);
    await deps.overrides.set(scope, ruleOverrideKey(existing.parsed.name), override);
    writeJson(response, 200, { ok: true, name: existing.parsed.name, override, workspace });
  });
  const table = [
    { path: ROUTES.rules, handler: list },
    { path: ROUTES.ruleRead, handler: read },
    { path: ROUTES.ruleSave, handler: save },
    { path: ROUTES.ruleDelete, handler: remove },
    { path: ROUTES.ruleSetGlobal, handler: setGlobal },
    { path: ROUTES.ruleSetOverride, handler: setOverride }
  ];
  return table.map((route) => ({
    kind: "exact",
    path: route.path,
    auth: "anonymous",
    handler: route.handler
  }));
}

// src/host/rules/tool.ts
function rulesLoadParametersSchema() {
  return {
    type: "object",
    additionalProperties: false,
    properties: {
      name: {
        type: "string",
        description: "\u8981\u52A0\u8F7D\u7684\u89C4\u5219\u540D\u5B57\uFF0C\u53D6\u81EA system-reminder \u91CC\u5217\u51FA\u7684\u53EF\u7528\u89C4\u5219\u3002"
      }
    },
    required: ["name"]
  };
}
function rulesLoadOutputSchema() {
  return {
    type: "object",
    additionalProperties: false,
    properties: {
      kind: { type: "string", const: "rule" },
      name: { type: "string" },
      displayPath: { type: "string" },
      body: { type: "string" }
    },
    required: ["kind", "name", "displayPath", "body"]
  };
}
function createRulesLoadTool(deps) {
  const definition = {
    name: RULES_TOOL_NAME,
    host: "independent",
    isConcurrencySafe: () => true,
    description: "\u6309\u540D\u5B57\u52A0\u8F7D\u4E00\u6761\u89C4\u5219\u7684\u5B8C\u6574\u6B63\u6587\u3002\u53EA\u6709\u300C\u667A\u80FD\u751F\u6548\u300D\u6216\u300C\u624B\u52A8\u751F\u6548\u300D\u7684\u89C4\u5219\u9700\u8981\u5B83\u2014\u2014\u59CB\u7EC8\u751F\u6548\u7684\u89C4\u5219\u5DF2\u7ECF\u5728\u4E0A\u4E0B\u6587\u91CC\u4E86\u3002\u540D\u5B57\u53D6\u81EA system-reminder \u4E2D\u5217\u51FA\u7684\u53EF\u7528\u89C4\u5219\uFF1B\u5148\u770B\u63CF\u8FF0\u5224\u65AD\u662F\u5426\u76F8\u5173\uFF0C\u518D\u52A0\u8F7D\u3002",
    parameters: rulesLoadParametersSchema(),
    output: {
      schema: rulesLoadOutputSchema(),
      render: (_args, value) => {
        const loaded = value;
        return [{
          type: "text",
          text: renderLoadedRule({
            name: loaded.name,
            displayPath: loaded.displayPath,
            changed: false,
            body: loaded.body
          })
        }];
      },
      presentationMeta: (_args, value) => {
        const loaded = value;
        return { kind: loaded.kind, name: loaded.name, path: loaded.displayPath };
      }
    },
    async execute(rawArgs, exec) {
      if (deps.enabled !== void 0 && !deps.enabled()) {
        throw new Error(`\u89C4\u5219\u6A21\u5757\u5DF2\u5728\u8BBE\u7F6E\u4E2D\u5173\u95ED\uFF0C\`${RULES_TOOL_NAME}\` \u4E0D\u80FD\u52A0\u8F7D\u89C4\u5219`);
      }
      const agent = exec.agent;
      if (agent === void 0) throw new Error(`\`${RULES_TOOL_NAME}\` \u9700\u8981\u4E00\u4E2A\u8C03\u7528\u5B83\u7684 Agent`);
      const raw = typeof rawArgs === "object" && rawArgs !== null ? rawArgs.name : void 0;
      const name2 = typeof raw === "string" ? raw.trim() : "";
      if (name2 === "") throw new Error(`\`${RULES_TOOL_NAME}\` \u9700\u8981\u4E00\u4E2A \`name\` \u89C4\u5219\u540D\u5B57`);
      const rule = await deps.loadFor(agent, name2);
      if (rule === void 0) {
        const available = await deps.availableFor(agent);
        throw new Error(
          `\u672A\u77E5\u7684\u89C4\u5219 "${name2}"\u3002\u5F53\u524D\u53EF\u7528\uFF1A${available.length === 0 ? "\uFF08\u6CA1\u6709\u53EF\u6309\u9700\u52A0\u8F7D\u7684\u89C4\u5219\uFF09" : available.join("\u3001")}`
        );
      }
      deps.markLoaded(agent, rule.parsed.name);
      return {
        kind: "rule",
        name: rule.parsed.name,
        displayPath: rule.ref.displayPath,
        body: rule.parsed.body
      };
    }
  };
  return deps.define === void 0 ? definition : deps.define(definition);
}

// src/host/store/settings-store.ts
import { readFile as readFile11, stat as stat13 } from "node:fs/promises";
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
    let text2;
    try {
      const info = await stat13(this.filePath);
      if (info.size > MAX_FILE_BYTES2) {
        this.lastError = `settings file is too large (${info.size} bytes)`;
        return;
      }
      text2 = await readFile11(this.filePath, "utf8");
    } catch (error) {
      if (isMissing6(error)) return;
      this.lastError = messageOf8(error);
      return;
    }
    try {
      this.current = sanitizeSettings(JSON.parse(text2));
    } catch (error) {
      this.lastError = messageOf8(error);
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
function isMissing6(error) {
  return typeof error === "object" && error !== null && error.code === "ENOENT";
}
function messageOf8(error) {
  return error instanceof Error ? error.message : String(error);
}

// src/host/workspace-choice.ts
import path23 from "node:path";
function chooseDefaultWorkspace(input) {
  const roots = input.registry.filter((root) => typeof root === "string" && root !== "");
  const first = roots[0] ?? null;
  if (input.rule !== "latest-session") return first;
  const cwd = input.sessionCwd;
  if (cwd === null || cwd === "" || !path23.isAbsolute(cwd)) return first;
  const wanted = canonicalWorkspaceRootSync(cwd);
  for (const root of roots) {
    if (canonicalWorkspaceRootSync(root) === wanted) return root;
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
  return path24.join(homedir3(), folder);
}
function messageOf9(error) {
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
  const store = new OverrideStore({ filePath: path24.join(dshHome, STATE_DIR_NAME, OVERRIDE_FILE_NAME) });
  const storeReady = store.load().catch((error) => warn(`skill-manager: cannot load overrides: ${messageOf9(error)}`));
  const settingsStore = new SettingsStore({ filePath: path24.join(dshHome, STATE_DIR_NAME, SETTINGS_FILE_NAME) });
  const settingsReady = settingsStore.load().catch(
    (error) => warn(`skill-manager: cannot load settings: ${messageOf9(error)}`)
  );
  const moduleOn = (id) => settingsStore.get().modules[id] !== false;
  const notifyModuleChange = () => {
    try {
      ctx.emit("skills/change");
    } catch {
    }
  };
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
      const environments = ctx.workspaceRegistry?.environments;
      for (const workspace of ctx.workspaceRegistry?.list() ?? []) {
        const environmentId = workspace.defaultEnvironmentId;
        if (environments === void 0 || typeof environmentId !== "string" || environmentId === "") continue;
        let root;
        try {
          root = environments.mainDirectory(environmentId);
        } catch {
          continue;
        }
        if (typeof root !== "string" || root === "") continue;
        rows.push({
          root,
          name: typeof workspace.title === "string" && workspace.title !== "" ? workspace.title : path24.basename(root),
          ...typeof workspace.id === "string" && workspace.id !== "" ? { id: workspace.id } : {}
        });
      }
    } catch (error) {
      warn(`skill-manager: cannot list workspaces: ${messageOf9(error)}`);
    }
    return rows;
  };
  const listWorkspaces = () => {
    const rows = [];
    const seen = /* @__PURE__ */ new Set();
    const push = (root, name2, registered) => {
      if (typeof root !== "string" || root === "") return;
      const key = normalizeWorkspaceRoot(root);
      if (seen.has(key)) return;
      seen.add(key);
      rows.push({ root, name: typeof name2 === "string" && name2 !== "" ? name2 : path24.basename(root), registered });
    };
    for (const entry of registryEntries()) push(entry.root, entry.name, true);
    try {
      for (const session of ctx.sessions?.list() ?? []) push(session.header?.cwd, void 0, false);
    } catch {
    }
    return rows;
  };
  const isLive = (workspaceRoot) => {
    const wanted = canonicalWorkspaceRootSync(workspaceRoot);
    try {
      for (const session of ctx.sessions?.list() ?? []) {
        const cwd = session.header?.cwd;
        if (typeof cwd !== "string" || cwd === "") continue;
        if (canonicalWorkspaceRootSync(cwd) === wanted) return true;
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
    return chosen === null ? process.cwd() : path24.resolve(chosen);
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
      warn(`skill-manager: registry snapshot failed: ${messageOf9(error)}`);
      return { rows: [], complete: false };
    }
  };
  const skillHomes = () => resolveRoots({
    dshHome,
    agentsHome,
    customSkillDirs: customSkillDirs(),
    workspaceRoot: null
  }).map((spec) => spec.root);
  const mcpStore = new McpStore({ filePath: path24.join(dshHome, STATE_DIR_NAME, MCP_FILE_NAME) });
  const mcpReady = mcpStore.load().catch((error) => warn(`skill-manager: cannot load MCP definitions: ${messageOf9(error)}`));
  const mcpOverrideIn = (workspaceRoot, name2) => {
    return store.get(workspaceRoot, mcpOverrideKey(name2));
  };
  const mcpDefinitionRoots = () => {
    const roots = /* @__PURE__ */ new Set();
    for (const record of mcpStore.all()) {
      if (record.scope !== "workspace" || record.workspaceRoot === null) continue;
      roots.add(record.workspaceRoot);
    }
    return [...roots];
  };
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
    warn,
    definitionRoots: mcpDefinitionRoots,
    // The lifecycle purges a retired configuration by dropping its overrides. MCP
    // definitions belong to the same configuration, so they are dropped with it:
    // a purged workspace must not leave an orphaned server definition behind that
    // no workspace can ever show.
    onPurge: async (workspaceRoot) => {
      try {
        const removed = await mcpStore.deleteWorkspace(workspaceRoot);
        if (removed > 0) await mcpRuntime.reconcile();
      } catch (error) {
        warn(`skill-manager: cannot drop MCP definitions of '${workspaceRoot}': ${messageOf9(error)}`);
      }
    }
  });
  const lifecycleReady = Promise.all([storeReady, settingsReady, mcpReady]).then(() => lifecycle.run()).catch((error) => warn(`skill-manager: lifecycle failed: ${messageOf9(error)}`));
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
  const mcpVisibleIn = (record, workspaceRoot) => {
    if (!moduleOn("mcp")) return false;
    const scope = canonicalWorkspaceRootSync(workspaceRoot);
    const paused = lifecycle.isPaused(scope);
    return visibleOf(record, scope, mcpOverrideIn(scope, record.name), paused);
  };
  const mcpForcedAnywhere = (record) => {
    if (record.enabled) return true;
    const key = mcpOverrideKey(record.name);
    for (const override of store.all()) {
      if (override.name !== key) continue;
      if (override.value !== "enabled") continue;
      if (!mcpVisibleIn(record, override.workspaceRoot)) continue;
      return true;
    }
    return false;
  };
  const mcpRuntime = createMcpRuntime({
    clientHost: getMcpClientHost(ctx),
    tools: getTools(ctx),
    agents: getAgents(ctx),
    sessions: ctx.sessions,
    workingDirectory: getWorkingDirectory(ctx),
    definitions: () => moduleOn("mcp") ? mcpStore.all() : [],
    visibleIn: mcpVisibleIn,
    forcedAnywhere: (record) => moduleOn("mcp") && mcpForcedAnywhere(record),
    paused: (workspaceRoot) => lifecycle.isPaused(workspaceRoot),
    warn,
    onStateChange: () => {
      try {
        ctx.emit("skills/change");
      } catch {
      }
    }
  });
  const mcpCatalog = createMcpCatalog({
    store: mcpStore,
    overrides: store,
    runtime: mcpRuntime,
    enabled: () => moduleOn("mcp"),
    // Custom servers declared in the profile composition (the MCP manager's
    // server rows and dictionary) are shown read-only here so the MCP tab is not
    // empty for a user who never added anything through this plugin. They are
    // user custom servers, not official connectors.
    profile: () => readProfileMcpRows({
      loader: getLoader(ctx),
      configEditor: getConfigEditor(ctx),
      manager: getMcpManager(ctx),
      tools: getTools(ctx),
      warn
    }),
    paused: (workspaceRoot) => lifecycle.isPaused(workspaceRoot),
    restorable: (workspaceRoot) => lifecycle.restorable(workspaceRoot),
    workspaces: (activeRoot) => catalog.workspaces(activeRoot)
  });
  ctx.effect(() => {
    let alive = true;
    void Promise.all([mcpReady, lifecycleReady]).then(() => {
      if (!alive) return void 0;
      return mcpRuntime.reconcile();
    }).catch((error) => warn(`skill-manager: MCP reconcile failed: ${messageOf9(error)}`));
    const listeners = [];
    const subscribe = (event) => {
      try {
        const off = ctx.on?.(event, () => mcpRuntime.refreshVisibility());
        if (typeof off === "function") listeners.push(off);
      } catch {
      }
    };
    subscribe("agent/created");
    subscribe("agent/disposed");
    subscribe("tools/change");
    return () => {
      alive = false;
      for (const off of listeners.splice(0)) off();
      mcpRuntime.dispose();
    };
  }, "skill-manager: MCP runtime");
  let provider = null;
  const invalidate = () => {
    try {
      provider?.invalidate();
    } catch (error) {
      warn(`skill-manager: invalidate failed: ${messageOf9(error)}`);
    }
    try {
      ctx.emit("skills/change");
    } catch {
    }
    void Promise.resolve().then(() => mcpRuntime.reconcile()).catch(() => void 0);
  };
  const readSkill = async (skillName, filePath) => {
    try {
      const { readFile: readFile12 } = await import("node:fs/promises");
      const parsed = parseFrontmatter(await readFile12(filePath, "utf8"));
      const rawDescription = parsed.data["description"];
      const description = typeof rawDescription === "string" && rawDescription.trim() !== "" ? rawDescription.trim() : skillName;
      const rawWhenToUse = parsed.data["whenToUse"] ?? parsed.data["when-to-use"];
      const whenToUse = typeof rawWhenToUse === "string" && rawWhenToUse.trim() !== "" ? rawWhenToUse.trim() : void 0;
      return { description, whenToUse, content: parsed.body, path: filePath };
    } catch (error) {
      warn(`skill-manager: cannot read '${skillName}' at ${filePath}: ${messageOf9(error)}`);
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
          enabled: () => moduleOn("skills"),
          warn
        }
      );
    } catch (error) {
      warn(`skill-manager: override provider registration failed: ${messageOf9(error)}`);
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
  const agentRoots = (workspaceRoot) => resolveAgentRoots({
    dshHome,
    agentsHome,
    customAgentDirs: config.customAgentDirs ?? [],
    ...config.claudeHome === void 0 ? {} : { claudeHome: config.claudeHome },
    workspaceRoot
  });
  const agentCatalog = createAgentCatalog({
    roots: agentRoots,
    warn,
    overrides: store,
    paused: (workspaceRoot) => lifecycle.isPaused(workspaceRoot),
    enabled: () => moduleOn("agents")
  });
  const agentStore = createAgentStore({
    catalog: agentCatalog,
    rootFor: (scope, workspaceRoot) => writableRootFor(scope, { dshHome, workspaceRoot })
  });
  let delegationReady = false;
  const delegationNotes = /* @__PURE__ */ new Set();
  const workspaceOfSession = (session) => {
    const workingDirectory = getWorkingDirectory(ctx);
    if (workingDirectory === void 0) return null;
    try {
      return workingDirectory.get(session);
    } catch {
      return null;
    }
  };
  const workspaceOfAgent = (context) => context.agent === void 0 ? null : workspaceOfSession(context.agent.session);
  const promptRegistry = getSystemPrompt(ctx);
  if (promptRegistry !== void 0) {
    ctx.effect(
      () => registerAgentCatalogContext(promptRegistry, {
        cachedFor: (workspaceRoot) => moduleOn("agents") ? agentCatalog.cachedFor(workspaceRoot) : [],
        workspaceOf: workspaceOfAgent,
        fallbackWorkspace: defaultWorkspace,
        maxChars: config.agentsPromptMaxChars,
        warn,
        ...config.delegateMaxDepth === void 0 ? {} : { maxDepth: config.delegateMaxDepth }
      }),
      "skill-manager: agent catalog"
    );
  }
  const inject2 = ctx.inject;
  if (inject2 === void 0) {
    delegationNotes.add("this host context has no `inject`, so the delegate tool cannot wait for its services");
  } else {
    try {
      inject2.call(ctx, ["tools", "subagents"], (child) => {
        const tools = optionalService(
          child,
          "tools",
          (service) => typeof service.register === "function"
        );
        const subagents = optionalService(
          child,
          "subagents",
          (service) => typeof service.startActivation === "function"
        );
        if (tools === void 0) delegationNotes.add("no `tools` service is mounted");
        if (subagents === void 0) delegationNotes.add("no `subagents` service is mounted");
        if (tools === void 0 || subagents === void 0) return;
        child.effect(
          () => {
            if (!moduleOn("agents")) return () => void 0;
            const definition = createDelegateTool({
              cardsFor: (workspaceRoot) => agentCatalog.cardsFor(workspaceRoot),
              bodyOf: (workspaceRoot, cardName) => agentCatalog.bodyOf(workspaceRoot, cardName),
              subagents,
              workspaceFor: (exec) => exec.agent === void 0 ? null : workspaceOfSession(exec.agent.session),
              fallbackWorkspace: defaultWorkspace,
              ...config.subagentProvider === void 0 ? {} : { providerName: config.subagentProvider },
              ...config.delegateMaxDepth === void 0 ? {} : { maxDepth: config.delegateMaxDepth }
            });
            try {
              const dispose = tools.register(definition);
              delegationReady = true;
              delegationNotes.clear();
              return () => {
                delegationReady = false;
                dispose();
              };
            } catch (error) {
              delegationNotes.add(`the delegate tool failed to register: ${messageOf9(error)}`);
              warn(`skill-manager: delegate tool registration failed: ${messageOf9(error)}`);
              return () => void 0;
            }
          },
          "skill-manager: delegate tool"
        );
      });
    } catch (error) {
      delegationNotes.add(`the delegate tool could not be wired: ${messageOf9(error)}`);
      warn(`skill-manager: delegation unavailable: ${messageOf9(error)}`);
    }
  }
  const rulesHome = config.rulesHome !== void 0 && config.rulesHome !== "" ? path24.resolve(config.rulesHome) : process.env["DSH_RULES_HOME"] !== void 0 && process.env["DSH_RULES_HOME"] !== "" ? path24.resolve(process.env["DSH_RULES_HOME"]) : path24.join(dshHome, RULES_DIR_NAME);
  const cwdOfAgent = (agent) => {
    if (typeof agent !== "object" || agent === null) return defaultWorkspace();
    const session = agent.session;
    const fromService = session === void 0 ? null : workspaceOfSession(session);
    if (fromService !== null && fromService !== "") return fromService;
    const header = session?.header?.cwd;
    return typeof header === "string" && header !== "" ? header : defaultWorkspace();
  };
  const ruleInjector = createRuleInjector({
    globalDir: rulesHome,
    cwdOf: cwdOfAgent,
    enabled: () => moduleOn("rules"),
    overrideOf: (workspaceRoot, name2) => store.get(workspaceRoot, ruleOverrideKey(name2)),
    paused: (workspaceRoot) => lifecycle.isPaused(canonicalWorkspaceRootSync(workspaceRoot)),
    ...config.rulesBudgetBytes === void 0 ? {} : { budgetBytes: config.rulesBudgetBytes },
    warn
  });
  const injectionNotes = /* @__PURE__ */ new Set();
  const toolNotes = /* @__PURE__ */ new Set();
  let ruleInjectionReady = false;
  ctx.effect(() => {
    const listeners = [];
    const subscribe = (event, listener, options) => {
      try {
        const off = ctx.on?.(event, listener, options);
        if (typeof off === "function") listeners.push(off);
      } catch (error) {
        warn(`skill-manager: cannot subscribe to '${event}': ${messageOf9(error)}`);
        injectionNotes.add(`cannot subscribe to '${event}': ${messageOf9(error)}`);
      }
    };
    subscribe("agent/pre-step", (...args) => {
      const payload = args[0];
      const next = args[1];
      if (payload === void 0 || typeof next !== "function") {
        return typeof next === "function" ? next() : void 0;
      }
      return ruleInjector.preStep(payload, next);
    });
    subscribe("tools/result", (...args) => {
      const exec = args[0];
      const result = args[1];
      if (exec === void 0 || result === void 0) return;
      ruleInjector.toolResult(exec, result);
    });
    subscribe("agent/disposed", (...args) => {
      const payload = args[0];
      if (typeof payload?.agent === "object" && payload.agent !== null) ruleInjector.forget(payload.agent);
    });
    ruleInjectionReady = ctx.on !== void 0 && listeners.length > 0;
    if (!ruleInjectionReady) {
      injectionNotes.add("this host context cannot subscribe to `agent/pre-step`, so rules are never injected");
    }
    return () => {
      ruleInjectionReady = false;
      for (const off of listeners.splice(0)) off();
    };
  }, "skill-manager: rule injection");
  let rulesToolReady = false;
  let ruleToolService;
  let disposeRuleTool;
  const dropRuleTool = () => {
    const dispose = disposeRuleTool;
    disposeRuleTool = void 0;
    rulesToolReady = false;
    if (dispose === void 0) return;
    try {
      dispose();
    } catch (error) {
      warn(`skill-manager: rule loader tool dispose failed: ${messageOf9(error)}`);
    }
  };
  const syncRuleTool = () => {
    if (ruleToolService === void 0) return;
    if (!moduleOn("rules")) {
      dropRuleTool();
      return;
    }
    if (disposeRuleTool !== void 0) return;
    const definition = createRulesLoadTool({
      loadFor: (agent, name2) => ruleInjector.loadFor(agent, name2),
      markLoaded: (agent, name2) => ruleInjector.markLoaded(agent, name2),
      availableFor: (agent) => ruleInjector.availableFor(agent),
      enabled: () => moduleOn("rules")
    });
    try {
      const dispose = ruleToolService.register(definition);
      disposeRuleTool = dispose;
      rulesToolReady = true;
      toolNotes.clear();
    } catch (error) {
      toolNotes.add(`the rule loader tool failed to register: ${messageOf9(error)}`);
      warn(`skill-manager: rule loader tool registration failed: ${messageOf9(error)}`);
    }
  };
  const ruleToolInject = ctx.inject;
  if (ruleToolInject === void 0) {
    toolNotes.add("this host context has no `inject`, so the rule loader tool cannot wait for its services");
  } else {
    try {
      ruleToolInject.call(ctx, ["tools"], (child) => {
        const tools = optionalService(
          child,
          "tools",
          (service) => typeof service.register === "function"
        );
        if (tools === void 0) {
          toolNotes.add("no `tools` service is mounted, so the model cannot load a smart or manual rule on demand");
          return;
        }
        ruleToolService = tools;
        child.effect(
          () => {
            syncRuleTool();
            return () => {
              ruleToolService = void 0;
              dropRuleTool();
            };
          },
          "skill-manager: rule loader tool"
        );
      });
    } catch (error) {
      toolNotes.add(`the rule loader tool could not be wired: ${messageOf9(error)}`);
      warn(`skill-manager: rule loader tool unavailable: ${messageOf9(error)}`);
    }
  }
  ctx.effect(() => {
    if (typeof ctx.on !== "function") return () => void 0;
    try {
      const off = ctx.on("skills/change", () => {
        syncRuleTool();
      });
      return () => {
        if (typeof off === "function") off();
      };
    } catch (error) {
      warn(`skill-manager: cannot subscribe to 'skills/change' for the rule loader tool: ${messageOf9(error)}`);
      return () => void 0;
    }
  }, "skill-manager: rule loader tool module switch");
  const readRulesFor = (workspaceRoot, touchedPaths) => readRules({
    globalDir: rulesHome,
    cwd: workspaceRoot,
    ...touchedPaths === void 0 ? {} : { touchedPaths },
    overrideOf: (name2) => store.get(workspaceRoot, ruleOverrideKey(name2)),
    paused: lifecycle.isPaused(canonicalWorkspaceRootSync(workspaceRoot))
  });
  const cwdOfSessionId = (sessionId) => {
    const agents = getAgents(ctx);
    if (agents === void 0) return null;
    try {
      const agent = agents.get(sessionId);
      return agent?.session === void 0 ? null : cwdOfAgent(agent);
    } catch {
      return null;
    }
  };
  const ruleRoutes = createRuleRoutes({
    read: readRulesFor,
    defaultWorkspace,
    cwdOfSession: cwdOfSessionId,
    globalDir: rulesHome,
    overrides: store,
    lifecycle,
    storeFor: (workspaceRoot) => createRuleStore({
      globalDir: rulesHome,
      workspaceRoot,
      read: async () => (await readRulesFor(workspaceRoot)).rules,
      readLayer: async (scopeDir) => (await readRulesFor(workspaceRoot, [scopeDir])).rules
    }),
    enabled: () => moduleOn("rules"),
    injectionReady: () => ruleInjectionReady,
    injectionNotes: () => [...injectionNotes],
    loaderReady: () => rulesToolReady,
    loaderNotes: () => [...toolNotes],
    ...config.rulesBudgetBytes === void 0 ? {} : { budgetBytes: config.rulesBudgetBytes },
    warn
  });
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
      skillsEnabled: () => moduleOn("skills"),
      onSettingsChange: () => {
        notifyModuleChange();
        invalidate();
      },
      invalidate,
      warn
    });
    const mcpRoutes = createMcpRoutes({
      store: mcpStore,
      storeReady: mcpReady,
      overrides: store,
      catalog: mcpCatalog,
      runtime: mcpRuntime,
      lifecycle,
      defaultWorkspace,
      // `invalidate` already reconciles the MCP runtime after refreshing the skill
      // caches, so the MCP routes share the same single hook rather than repeating
      // the refresh.
      invalidate,
      warn,
      enabled: () => moduleOn("mcp")
    });
    const agentRoutes = createAgentRoutes({
      catalog: agentCatalog,
      store: agentStore,
      delegationReady: () => delegationReady,
      delegationNotes: () => [...delegationNotes],
      defaultWorkspace,
      overrides: store,
      lifecycle,
      warn,
      enabled: () => moduleOn("agents")
    });
    const disposers = [...routes, ...mcpRoutes, ...agentRoutes, ...ruleRoutes].map(
      (route) => ctx.webServer.register(route)
    );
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
