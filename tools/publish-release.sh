#!/usr/bin/env bash
# Called only by the approved current-main Pages workflow after live verification.
set -euo pipefail
: "${GITHUB_REPOSITORY:?}" "${SOURCE_COMMIT:?}" "${EXPECTED_SHA:?}" "${EXPECTED_EMPTY_SHA:?}"
tag=$(cat RELEASE_VERSION)
[[ "$tag" =~ ^v[0-9]+\.[0-9]+\.[0-9]+$ ]]
files=(html_dbms.html html_dbms_cash_demo.html)
check_main() {
    test "$(git rev-parse HEAD)" = "$SOURCE_COMMIT"
    test "$(gh api "repos/$GITHUB_REPOSITORY/git/ref/heads/main" --jq .object.sha)" = "$SOURCE_COMMIT"
    for workflow in quality.yml repo-guard.yml; do
        gh api "repos/$GITHUB_REPOSITORY/actions/workflows/$workflow/runs?head_sha=$SOURCE_COMMIT&branch=main&event=push&status=success" --jq '.total_count' | grep -Eq '^[1-9][0-9]*$'
    done
}
check_main
printf '%s  %s\n' "$EXPECTED_EMPTY_SHA" "dist/${files[0]}" "$EXPECTED_SHA" "dist/${files[1]}" | sha256sum --check
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
# An existing tag is never moved. Resolve even annotated tags to the commit.
tag_commit() {
    git fetch --no-tags origin "refs/tags/$tag" >&2 || return
    git rev-parse 'FETCH_HEAD^{commit}'
}
if ! gh release view "$tag" --json isDraft,assets,tagName,isPrerelease > "$tmp/release.json"; then
    check_main
    if git ls-remote --exit-code --refs origin "refs/tags/$tag" > "$tmp/tag"; then
        test "$(tag_commit)" = "$SOURCE_COMMIT"
    else
        test "$?" -eq 2
        gh api --method POST "repos/$GITHUB_REPOSITORY/git/refs" -f "ref=refs/tags/$tag" -f "sha=$SOURCE_COMMIT" >/dev/null
    fi
    test "$(tag_commit)" = "$SOURCE_COMMIT"
    {
        printf 'HTML_DBMS/5 — две автономные сборки.\n\nCommit: %s\n\nSHA-256:\n\n```text\n' "$SOURCE_COMMIT"
        (cd dist && sha256sum "${files[@]}")
        printf '```\n\nПустая СУБД и учебная касса (утверждённая синтетика). Не криптографическая сертификация.\n'
    } > "$tmp/notes"
    gh release create "$tag" --verify-tag --draft --title "HTML_DBMS ${tag#v}" --notes-file "$tmp/notes" "dist/${files[0]}" "dist/${files[1]}"
fi
# Validate metadata, the exact tagged tree and both uploaded bytes.
gh release view "$tag" --json isDraft,assets,tagName,isPrerelease > "$tmp/release.json"
jq -e --arg tag "$tag" '.tagName == $tag and (.isPrerelease|not) and ([.assets[].name]|sort) == ["html_dbms.html","html_dbms_cash_demo.html"]' "$tmp/release.json"
release_commit=$(tag_commit)
for file in "${files[@]}"; do
    git show "$release_commit:dist/$file" > "$tmp/tag-$file"
    cmp "dist/$file" "$tmp/tag-$file"
done
mkdir "$tmp/assets"
gh release download "$tag" --dir "$tmp/assets"
for file in "${files[@]}"; do cmp "dist/$file" "$tmp/assets/$file"; done
if jq -e '.isDraft' "$tmp/release.json" >/dev/null; then
    test "$release_commit" = "$SOURCE_COMMIT"
    check_main
    gh release edit "$tag" --draft=false --latest
fi
gh release view "$tag" --json isDraft,assets,tagName,isPrerelease,url > "$tmp/release.json"
jq -e --arg tag "$tag" '.tagName == $tag and (.isDraft|not) and (.isPrerelease|not) and ([.assets[].name]|sort) == ["html_dbms.html","html_dbms_cash_demo.html"]' "$tmp/release.json"
# The public downloads, not merely the authenticated asset API, must match.
for file in "${files[@]}"; do
    curl -fsSL --retry 5 --retry-all-errors --max-time 60 "https://github.com/$GITHUB_REPOSITORY/releases/download/$tag/$file" -o "$tmp/public-$file"
    cmp "dist/$file" "$tmp/public-$file"
done
test "$(tag_commit)" = "$release_commit"
echo "RELEASE TWO HTML ASSETS PASS $tag $release_commit"
jq -r .url "$tmp/release.json"
