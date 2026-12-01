// Opt in explicitly: returning this whole field log exercises output latency, not just input size.
const original = Array.from({ length: 182 }, (_, i) =>
  `Bed ${i + 1}: The green beans were ready to pick this morning. We left the smaller pods to ripen for another day.`,
).join("\n\n");

export const nearLimit = {
  request: { markdown: original, target: { from: 0, to: original.length }, original,
    instruction: "Correct any spelling errors. If there are none, return the entire field log unchanged.", history: [] },
  expectations: { unchanged: true },
};
