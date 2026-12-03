export const MAX_MARKDOWN_LENGTH = 100_000;
export const MAX_TARGET_LENGTH = 20_000;
export const MIN_INSTRUCTION_LENGTH = 1;
export const MAX_INSTRUCTION_LENGTH = 500;
export const MAX_HISTORY_TURNS = 5;

export const insertionLimit = (documentLength: number, originalLength: number) =>
  Math.min(MAX_TARGET_LENGTH, MAX_MARKDOWN_LENGTH - documentLength + originalLength);

// A parsed ordinary replacement can join its neighbours: only the editor knows the final document length.
export const replacementLimit = (documentLength: number, originalLength: number, emptyLine?: true) =>
  emptyLine ? insertionLimit(documentLength, originalLength) : MAX_MARKDOWN_LENGTH;
