#!/usr/bin/env node

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, "..");

const MAX_AGENTS_BYTES = 24_000;
const SKILL_NAME_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const ALLOWED_EMAIL_DOMAINS = new Set([
  "example.com",
  "example.invalid",
  "users.noreply.github.com",
]);

const errors = [];
const stats = {
  agentsBytes: 0,
  skillsChecked: 0,
  markdownFilesChecked: 0,
  linksChecked: 0,
};

function rel(filePath) {
  return path.relative(ROOT, filePath).split(path.sep).join("/");
}

function addError(msg) {
  errors.push(msg);
}

function collectMarkdownFiles(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      collectMarkdownFiles(full, out);
    } else if (entry.isFile() && entry.name.endsWith(".md")) {
      out.push(full);
    }
  }
  return out;
}

function parseFrontmatter(content) {
  const match = content.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/);
  if (!match) return null;

  const raw = match[1];
  const lines = raw.split(/\r?\n/);
  const data = {};

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (!line.trim() || line.trim().startsWith("#")) continue;

    const kv = line.match(/^([A-Za-z0-9_-]+)\s*:\s*(.*)$/);
    if (!kv) continue;

    const key = kv[1];
    let val = kv[2].trim();

    if (val === "|" || val === ">") {
      const blockLines = [];
      while (i + 1 < lines.length && /^[ \t]+/.test(lines[i + 1])) {
        i += 1;
        blockLines.push(lines[i].trim());
      }
      val = blockLines.join(val === ">" ? " " : "\n").trim();
    } else if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1).trim();
    }

    data[key] = val;
  }

  return {
    data,
    body: content.slice(match[0].length),
  };
}

function stripCodeAndComments(markdown) {
  // 1. Remove fenced code blocks (``` or ~~~, 3+ chars)
  let text = markdown.replace(
    /(^|\r?\n)[ \t]*(`{3,}|~{3,})[^\r\n]*\r?\n[\s\S]*?\r?\n[ \t]*\2[ \t]*(?=\r?\n|$)/g,
    "$1"
  );
  // 2. Remove inline code spans (`...`, ``...``, etc.)
  text = text.replace(/(`+)([\s\S]*?)\1/g, "");
  // 3. Remove HTML comments
  text = text.replace(/<!--[\s\S]*?-->/g, "");
  return text;
}

function validateAgentsMd() {
  const agentsPath = path.join(ROOT, "AGENTS.md");
  if (!fs.existsSync(agentsPath)) {
    addError("AGENTS.md is missing at repository root.");
    return "";
  }

  const content = fs.readFileSync(agentsPath, "utf8");
  const byteLen = Buffer.byteLength(content, "utf8");
  stats.agentsBytes = byteLen;

  if (byteLen >= MAX_AGENTS_BYTES) {
    addError(
      `AGENTS.md is ${byteLen} bytes, which must be < ${MAX_AGENTS_BYTES} bytes.`
    );
  }

  return content;
}

function validateSkillsJson() {
  const skillsJsonPath = path.join(ROOT, ".agents", "skills.json");
  if (!fs.existsSync(skillsJsonPath)) {
    addError(".agents/skills.json is missing.");
    return;
  }

  let parsed;
  try {
    parsed = JSON.parse(fs.readFileSync(skillsJsonPath, "utf8"));
  } catch (err) {
    addError(`.agents/skills.json is invalid JSON: ${err.message}`);
    return;
  }

  if (!parsed || !Array.isArray(parsed.entries) || parsed.entries.length === 0) {
    addError('.agents/skills.json must contain a non-empty "entries" array.');
    return;
  }

  const hasSkillsEntry = parsed.entries.some(
    (entry) =>
      entry &&
      typeof entry.path === "string" &&
      path.resolve(ROOT, entry.path) === path.resolve(ROOT, "skills")
  );

  if (!hasSkillsEntry) {
    addError('.agents/skills.json "entries" must include { "path": "skills" }.');
  }
}

function validateSkills(agentsContent) {
  const skillsDir = path.join(ROOT, "skills");
  if (!fs.existsSync(skillsDir)) {
    addError("skills/ directory is missing.");
    return;
  }

  const skillsReadmePath = path.join(skillsDir, "README.md");
  let skillsReadme = "";
  if (!fs.existsSync(skillsReadmePath)) {
    addError("skills/README.md is missing.");
  } else {
    skillsReadme = fs.readFileSync(skillsReadmePath, "utf8");
  }

  const skillDirs = fs
    .readdirSync(skillsDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();

  const existingSkills = new Set(skillDirs);

  for (const dirName of skillDirs) {
    stats.skillsChecked += 1;

    if (!SKILL_NAME_RE.test(dirName)) {
      addError(
        `skills/${dirName}: directory name must be lowercase hyphenated (${SKILL_NAME_RE}).`
      );
    }

    const skillMdPath = path.join(skillsDir, dirName, "SKILL.md");
    if (!fs.existsSync(skillMdPath)) {
      addError(`skills/${dirName}/SKILL.md is missing.`);
      continue;
    }

    const content = fs.readFileSync(skillMdPath, "utf8");
    const fm = parseFrontmatter(content);
    if (!fm) {
      addError(`skills/${dirName}/SKILL.md is missing valid YAML frontmatter.`);
    } else {
      if (fm.data.name !== dirName) {
        addError(
          `skills/${dirName}/SKILL.md frontmatter name "${fm.data.name ?? ""}" must match directory name "${dirName}".`
        );
      }
      if (!fm.data.description || fm.data.description.trim().length === 0) {
        addError(
          `skills/${dirName}/SKILL.md frontmatter must include a non-empty description.`
        );
      }
      if (!/^##\s+Validation\b/m.test(fm.body)) {
        addError(
          `skills/${dirName}/SKILL.md must include a "## Validation" heading.`
        );
      }
    }

    if (skillsReadme) {
      const linkRe = new RegExp(
        `\\]\\((?:\\.\\/)?${dirName}\\/SKILL\\.md(?:\\s+["'][^"']*["'])?\\)`
      );
      if (!linkRe.test(skillsReadme)) {
        addError(
          `skills/README.md does not link to ./${dirName}/SKILL.md.`
        );
      }
    }
  }

  if (agentsContent) {
    const strippedAgents = stripCodeAndComments(agentsContent);
    const refRe = /\bskills\/([a-z0-9-]+)(?:\/SKILL\.md)?\b/g;
    let match;
    while ((match = refRe.exec(strippedAgents)) !== null) {
      const name = match[1];
      if (name === "README" || name === "README.md") continue;
      if (!existingSkills.has(name)) {
        addError(
          `AGENTS.md references skills/${name}, which does not exist under skills/.`
        );
      }
    }
  }
}

function extractTargetPath(rawTarget) {
  let target = rawTarget.trim();
  if (target.startsWith("<") && target.includes(">")) {
    target = target.slice(1, target.indexOf(">")).trim();
  } else {
    // Strip optional markdown link title: path "title" or path 'title'
    const titleMatch = target.match(/^(\S+)\s+["'][\s\S]*["']$/);
    if (titleMatch) {
      target = titleMatch[1];
    }
  }
  return target;
}

function validateLinksAndPrivacy() {
  const files = [];
  for (const rootFile of ["AGENTS.md", "CLAUDE.md", "README.md"]) {
    const p = path.join(ROOT, rootFile);
    if (fs.existsSync(p)) files.push(p);
  }
  collectMarkdownFiles(path.join(ROOT, "docs"), files);
  collectMarkdownFiles(path.join(ROOT, "skills"), files);

  const linkRe = /\[[^\]]*\]\(([^)]+)\)/g;
  const emailRe = /\b[A-Za-z0-9._%+-]+@([A-Za-z0-9.-]+\.[A-Za-z]{2,})\b/g;

  for (const filePath of files) {
    stats.markdownFilesChecked += 1;
    const raw = fs.readFileSync(filePath, "utf8");
    const stripped = stripCodeAndComments(raw);

    // Relative markdown link checks
    let match;
    linkRe.lastIndex = 0;
    while ((match = linkRe.exec(stripped)) !== null) {
      const target = extractTargetPath(match[1]);
      if (
        !target ||
        target.startsWith("#") ||
        /^https?:\/\//i.test(target) ||
        /^mailto:/i.test(target) ||
        /^tel:/i.test(target)
      ) {
        continue;
      }

      const withoutFragment = target.split("#")[0];
      if (!withoutFragment) continue;

      let decoded = withoutFragment;
      try {
        decoded = decodeURIComponent(withoutFragment);
      } catch {
        // Use raw path if URI decoding fails
      }

      stats.linksChecked += 1;
      const resolved = decoded.startsWith("/")
        ? path.join(ROOT, decoded.slice(1))
        : path.resolve(path.dirname(filePath), decoded);

      if (!fs.existsSync(resolved)) {
        addError(`${rel(filePath)}: broken relative link "${target}".`);
      }
    }

    // Privacy check: disallow real Gmail addresses in docs/skills
    emailRe.lastIndex = 0;
    let emailMatch;
    while ((emailMatch = emailRe.exec(raw)) !== null) {
      const domain = emailMatch[1].toLowerCase();
      if (ALLOWED_EMAIL_DOMAINS.has(domain)) continue;
      if (domain === "gmail.com" || domain === "googlemail.com") {
        addError(
          `${rel(filePath)}: disallowed real Gmail address "${emailMatch[0]}" (use @example.com or @example.invalid).`
        );
      }
    }
  }
}

const agentsContent = validateAgentsMd();
validateSkillsJson();
validateSkills(agentsContent);
validateLinksAndPrivacy();

if (errors.length > 0) {
  console.error(`Validation failed with ${errors.length} error(s):`);
  for (const err of errors) {
    console.error(`  - ${err}`);
  }
  process.exit(1);
}

console.log(
  `Validation passed: AGENTS.md=${stats.agentsBytes}B (<${MAX_AGENTS_BYTES}B), ` +
    `skills=${stats.skillsChecked}, markdownFiles=${stats.markdownFilesChecked}, ` +
    `relativeLinks=${stats.linksChecked}`
);
