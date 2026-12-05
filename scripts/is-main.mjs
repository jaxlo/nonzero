// "Was this module started as the program, or imported by another one?"
//
// Every script here ends with `if (isMain(import.meta.url)) main()`, so that a
// test can import its functions without the script running.
//
// The obvious test, `process.argv[1] === fileURLToPath(import.meta.url)`, is
// wrong when the script is reached through a symbolic link (a linked checkout,
// a linked scripts directory, /tmp on some systems). Node gives a module the
// REAL path of its file, while argv[1] is the path as it was typed, so the two
// strings differ, main() is skipped, and the script does nothing and exits
// with code 0: the worst outcome for a build step. Resolving both sides to
// real paths first makes the comparison about files, not spellings.

import { realpathSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

/**
 * @param {string} moduleUrl  the caller's import.meta.url
 * @returns {boolean} true if that module is the file Node was started with
 */
export function isMain(moduleUrl) {
  try {
    return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(moduleUrl))
  } catch {
    // No argv[1] (node -e), or one that is not a file: something else is the program.
    return false
  }
}
