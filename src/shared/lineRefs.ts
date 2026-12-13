/**
 * The prompt rule that asks an agent to write code locations in a form prv
 * turns into links to the diff (see src/ui/lineRefs.ts). Shared by the diff
 * chat and Generate, so both ask for the same shape.
 */
export const LINE_REF_RULE = [
  "When you point at a place in the code, write its location as `path:line` or",
  "`path:start-end`, with the path as the diff names it and line numbers in the",
  "new version of the file (the old version for a deleted file). prv turns these",
  "into links to that line of the diff.",
].join("\n");
