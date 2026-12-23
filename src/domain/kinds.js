// Task kinds: the branch prefix, the GitHub label and the name people see.
export const KINDS = {
  feat: { label: "enhancement", display: "Feature" },
  fix: { label: "bug", display: "Bug fix" },
  hotfix: { label: "bug", display: "Hotfix" },
  chore: { label: "chore", display: "Chore" },
  docs: { label: "documentation", display: "Docs" },
  refactor: { label: "refactor", display: "Refactor" },
};
export const KIND_NAMES = Object.keys(KINDS);
