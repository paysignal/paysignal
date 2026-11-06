// A frozen copy is a folder kept in one repo but made from another: paysignal-dotnet keeps the recorded fixtures
// from spec/fixtures here, and the admin bundle built in paysignal-ui. Each carries a stamp, frozen-copy.json,
// naming its source, the source's commit it was copied from, and a hash of its content. paysignal-dotnet's tests
// check the copy against the hash, so a copy edited by hand fails there; run.mjs compares the copy with its source
// here, so a stale one fails `node run.mjs all test`.
//
// paysignal-ui's scripts/frozen-copy.js writes the admin bundle's stamp with the same code: keep the two in step,
// and with FrozenCopy.cs in paysignal-dotnet's tests, which reads them. Built-in modules only.

import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { capture, RunError } from './run-lib.mjs';

/** The stamp's file name, in the copy's own folder. It is not part of what it describes. */
export const STAMP = 'frozen-copy.json';

// Files the operating system leaves in a folder opened in its file browser. Git ignores them, so they are never
// part of a copy.
const SYSTEM_FILES = new Set(['.DS_Store', 'Thumbs.db']);

/**
 * Every file in a copy but its stamp and the system's own files, as `/`-separated paths relative to the folder,
 * in code-unit order.
 *
 * @param {string} folder
 * @returns {string[]}
 */
export function filesIn(folder)
{
    return readdirSync(folder, { recursive: true, withFileTypes: true })
        .filter(entry => entry.isFile() && !SYSTEM_FILES.has(entry.name))
        .map(entry => relative(folder, join(entry.parentPath, entry.name)).split(sep).join('/'))
        .filter(path => path !== STAMP)
        .sort();
}

/**
 * The hash of a copy's content: the SHA-256 of one line per file, `<SHA-256 of its bytes>  <path>`, the format
 * `sha256sum` prints, in the order of {@link filesIn}. From a shell in the folder:
 * `find . -type f ! -path ./frozen-copy.json ! -name .DS_Store ! -name Thumbs.db | cut -c3- | LC_ALL=C sort | xargs sha256sum | sha256sum`.
 *
 * @param {string} folder
 * @returns {string} lowercase hex
 */
export function contentHash(folder)
{
    const lines = filesIn(folder).map(path => `${sha256(readFileSync(join(folder, path)))}  ${path}\n`).join('');
    return sha256(Buffer.from(lines, 'utf8'));
}

/**
 * The commit a copy is made from: the source clone's HEAD, with `-dirty` after it when the paths it is made from
 * have changes not committed there, as `git describe --dirty` marks them. paysignal-dotnet's CI refuses a dirty
 * one, since that copy came from no commit.
 *
 * @param {string} clone The source repo's folder.
 * @param {string[]} paths What the copy is made from, relative to the clone.
 * @returns {string}
 */
export function sourceCommit(clone, paths)
{
    const head = capture('git', ['-C', clone, 'rev-parse', 'HEAD']);
    if (!head) throw new RunError(`Can't read the commit of ${clone}: is it a git clone, with git on the PATH?`, 1);
    const changes = capture('git', ['-C', clone, 'status', '--porcelain', '--', ...paths]);
    return changes ? `${head}-dirty` : head;
}

/**
 * Writes a copy's stamp.
 *
 * @param {string} folder The copy.
 * @param {{ source: string, commit: string }} origin Where it was made from, for a person to read, and which commit.
 */
export function writeStamp(folder, { source, commit })
{
    const stamp = { source, commit, sha256: contentHash(folder) };
    writeFileSync(join(folder, STAMP), `${JSON.stringify(stamp, null, 4)}\n`);
}

/**
 * The files that differ between a source and its copy, stamps aside: missing from either, or not the same bytes.
 *
 * @param {string} source
 * @param {string} copy
 * @returns {string[]}
 */
export function differences(source, copy)
{
    const ours = filesIn(source);
    const theirs = filesIn(copy);
    return [...new Set([...ours, ...theirs])].sort().filter(path =>
        !ours.includes(path) || !theirs.includes(path)
        || !readFileSync(join(source, path)).equals(readFileSync(join(copy, path))));
}

function sha256(bytes)
{
    return createHash('sha256').update(bytes).digest('hex');
}
