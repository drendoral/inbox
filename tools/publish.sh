#!/usr/bin/env bash
# Publishes the app to GitHub Pages (https://drendoral.github.io/inbox/).
# This folder (C:\dev\inbox) IS the Git copy of the repository: commit and push.
#   bash tools/publish.sh "What changed"
# Uses the GitHub sign-in already on this PC (gh / Git Credential Manager).
set -euo pipefail
cd "$(dirname "$0")/.."
MSG="${1:-Update the app}"

git pull --ff-only --quiet
git add -A          # .gitignore keeps private/, design/ and APKs out
if git diff --cached --quiet; then
  echo "Nothing changed - nothing to publish."
  exit 0
fi
git commit --quiet -m "$MSG" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
git push --quiet
echo "Published: $(git log -1 --format='%h %s')"
git show --stat --format= HEAD
