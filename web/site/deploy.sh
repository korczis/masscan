#!/bin/sh
# Puts a built site on the branch gh-pages, which GitHub Pages serves. The workflow and a person use
# this same script. Each publication is a commit on top of the last one, so nothing is overwritten.
#
#   sh web/site/deploy.sh web/public
#
# It needs a site that says which commit it was built from, and the right to push to origin.
set -eu
site=$(cd "${1:?names the built site}" && pwd)
cd "$(dirname "$0")/../.."
built=$(cat "$site/revision.txt")
[ -f "$site/index.html" ] && [ -f "$site/404.html" ] && [ -f "$site/.nojekyll" ] || { echo "deploy: $site is no built site" >&2; exit 1; }

index=$(mktemp -d)
trap 'rm -rf "$index"' EXIT
export GIT_INDEX_FILE="$index/index"
git fetch --quiet origin gh-pages
last=$(git rev-parse FETCH_HEAD)
git --work-tree="$site" add --all --force "$site"
tree=$(git write-tree)
if [ "$tree" = "$(git rev-parse "$last^{tree}")" ]; then
  echo "deploy: gh-pages holds this site already"
  exit 0
fi
next=$(git commit-tree "$tree" -p "$last" -m "site: $built")
git push --quiet origin "$next:refs/heads/gh-pages"
echo "deploy: $built is $next on gh-pages"
