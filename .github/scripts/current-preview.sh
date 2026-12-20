# Source before a preview write. A stale request ends the calling step.
pr=$(gh api "repos/$GITHUB_REPOSITORY/pulls/$PR")
if [[ $MODE == close ]]; then
  [[ $(jq -r .state <<<"$pr") == closed ]] || exit 0
else
  jq -e '.state=="open" and .head.repo.full_name==env.GITHUB_REPOSITORY and
    .head.sha==env.HEAD and .base.ref=="main" and any(.labels[]; .name=="preview")' <<<"$pr" >/dev/null || exit 0
fi
