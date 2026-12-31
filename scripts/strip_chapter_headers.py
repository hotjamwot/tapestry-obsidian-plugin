#!/usr/bin/env python3
"""Remove Outline transclusions (and optionally H1s) from Tapestry chapters.

Conservative by design:
- Only files whose frontmatter `type` includes `chapter` are considered.
- Only a transclusion that is the FIRST non-blank body line and matches
  `![[<name> - Chapter Outline#<number>]]` is removed.
- The H1 is removed only with --remove-h1, and only when it is the
  expected `# <number> ...` line matching the frontmatter number.
- Frontmatter is never touched. Prose is never touched.
- Default is --dry-run: prints what WOULD change, writes nothing.
  Use --apply to write. Always commit/backup the vault first.
"""

import argparse
import re
import sys
from pathlib import Path

TRANSCLUSION = re.compile(r"^!\[\[[^\]\n]* - Chapter Outline#[^\]\n]*\]\]\s*$")
H1_NUMBERED = re.compile(r"^#\s+(\d+\.\d+)(\s+.*)?$")


def split_frontmatter(text):
    if not text.startswith("---\n"):
        return None, text
    end = text.find("\n---\n", 4)
    if end == -1:
        return None, text
    return text[4:end], text[end + 5:]


def is_chapter(fm):
    if fm is None:
        return False
    m = re.search(r"^type:\s*(.*)$", fm, re.M)
    if not m:
        return False
    if "chapter" in m.group(1):
        return True
    for line in fm[m.end():].split("\n"):
        if not line.strip():
            continue
        if line[:1] in (" ", "\t", "-"):
            if "chapter" in line:
                return True
            continue
        break
    return False


def chapter_number(fm):
    m = re.search(r'^number:\s*"?(\d+\.\d+)"?', fm, re.M)
    return m.group(1) if m else None


def collapse_blanks(lines, i):
    while i + 1 < len(lines) and lines[i].strip() == "" and lines[i + 1].strip() == "":
        del lines[i + 1]


def process(text, remove_h1):
    fm, body = split_frontmatter(text)
    if fm is None or not is_chapter(fm):
        return text, []
    lines = body.split("\n")
    actions = []

    i = 0
    while i < len(lines) and lines[i].strip() == "":
        i += 1
    if i < len(lines) and TRANSCLUSION.match(lines[i]):
        actions.append(f"transclusion: {lines[i].strip()}")
        del lines[i]
        collapse_blanks(lines, i)

    if remove_h1:
        number = chapter_number(fm)
        j = 0
        while j < len(lines) and lines[j].strip() == "":
            j += 1
        if j < len(lines) and lines[j].startswith("# "):
            m = H1_NUMBERED.match(lines[j])
            if m:
                if number is None or m.group(1) == number:
                    actions.append(f"H1: {lines[j].strip()}")
                    del lines[j]
                    collapse_blanks(lines, j)
                else:
                    actions.append(f"SKIP H1 (mismatch {m.group(1)} != {number}): {lines[j].strip()}")

    return ("---\n" + fm + "\n---\n" + "\n".join(lines)), actions


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("roots", nargs="+", help="Book folders (searched recursively)")
    ap.add_argument("--apply", action="store_true", help="Write changes (default: dry-run)")
    ap.add_argument("--remove-h1", action="store_true", help="Also remove the numbered H1")
    args = ap.parse_args()

    files = []
    for root in args.roots:
        files.extend(sorted(Path(root).rglob("*.md")))
    changed = 0
    for path in files:
        text = path.read_text(encoding="utf-8")
        new_text, actions = process(text, args.remove_h1)
        real = [a for a in actions if a.startswith(("transclusion", "H1:"))]
        if not real and not actions:
            continue
        changed += 1
        print(f"{'[apply]' if args.apply else '[dry-run]'} {path}")
        for a in actions:
            print(f"    - {a}")
        if args.apply and new_text != text:
            path.write_text(new_text, encoding="utf-8")
    print(f"\n{changed} file(s) {'changed' if args.apply else 'would change'} of {len(files)} scanned.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
