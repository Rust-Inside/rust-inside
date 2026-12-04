#!/usr/bin/env bash
set -euo pipefail
repo="${1:?Pass owner/repository}"
tag="${2:?Pass the source tag}"
directory="${3:?Pass the service asset directory}"
if ! release_id="$(gh release view "$tag" --repo "$repo" --json databaseId --jq .databaseId 2>/dev/null)"; then
  gh release create "$tag" --repo "$repo" --verify-tag --title "$tag" --generate-notes "$directory"/*
  exit 0
fi
assets="$(gh api --paginate --slurp "repos/$repo/releases/$release_id/assets?per_page=100")"
for file in "$directory"/*; do
  digest="$(jq -r --arg name "$(basename "$file")" '.[][] | select(.name == $name) | .digest' <<< "$assets")"
  if [[ -z "$digest" ]]; then
    gh release upload "$tag" "$file" --repo "$repo"
  else
    expected="sha256:$(shasum -a 256 "$file" | cut -d' ' -f1)"
    [[ "$digest" == "$expected" ]] || { echo "Conflicting release asset: $(basename "$file")" >&2; exit 1; }
  fi
done
