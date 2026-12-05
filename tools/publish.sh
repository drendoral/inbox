#!/usr/bin/env bash
# Publishes the app to GitHub Pages (https://drendoral.github.io/inbox/).
# Copies this folder into the local Git copy of the repository and pushes it.
#   bash phrase-inbox/tools/publish.sh "What changed"
# Uses the GitHub sign-in already on this PC (gh / Git Credential Manager).
set -euo pipefail

SRC="$(cd "$(dirname "$0")/.." && pwd)"          # the phrase-inbox folder
REPO="/c/Users/drend/Claude/inbox-repo"            # outside Google Drive on purpose
MSG="${1:-Update the app}"

if [ ! -d "$REPO/.git" ]; then
  git clone https://github.com/drendoral/inbox.git "$REPO"
fi

cd "$REPO"
git pull --ff-only --quiet

# Copy every app file (this folder holds no secrets: the token and keys live elsewhere).
cp -r "$SRC"/. "$REPO"/

git add -A
if git diff --cached --quiet; then
  echo "Nothing changed - nothing to publish."
  exit 0
fi
git commit --quiet -m "$MSG" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
git push --quiet
echo "Published: $(git log -1 --format='%h %s')"
git show --stat --format= HEAD
