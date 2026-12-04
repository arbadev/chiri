import { expect, test } from "vitest";
import { commandIds, commandNamed, commandPlace, commands, readCommands } from "../../src/domain/commands";

test("a leading command is read with the writer's own words after it", () => {
  expect(readCommands("/formal keep the dates", "text")).toEqual({ commands: ["formal"], rest: "keep the dates" });
  expect(readCommands("  /formal", "text")).toEqual({ commands: ["formal"], rest: "" });
  expect(readCommands("/Formal", "text")).toEqual({ commands: ["formal"], rest: "" });
});

test("aliases name their command", () => {
  expect(readCommands("/shorter", "text").commands).toEqual(["shorten"]);
  expect(readCommands("/proofread now", "text")).toEqual({ commands: ["fix"], rest: "now" });
  expect(readCommands("/list", "text").commands).toEqual(["bullets"]);
  expect(readCommands("/tldr", "line").commands).toEqual(["summary"]);
});

test("several commands may lead, each counted once, until a word that is not one", () => {
  expect(readCommands("/shorten /formal keep the dates", "text")).toEqual({ commands: ["shorten", "formal"], rest: "keep the dates" });
  expect(readCommands("/shorten /shorter /formal", "text")).toEqual({ commands: ["shorten", "formal"], rest: "" });
  expect(readCommands("/shorten /zz /formal", "text")).toEqual({ commands: ["shorten"], rest: "/zz /formal" });
});

test("any other slash word is plain text, sent as typed", () => {
  for (const instruction of ["/zz", "/formalize it", "/formal, please", "use /formal", "Make it /formal", "/", "//formal", "and/or"]) {
    expect(readCommands(instruction, "text"), instruction).toEqual({ commands: [], rest: instruction.trimStart() });
  }
});

test("a command counts only where it applies: an empty line takes the writing commands, text the editing ones", () => {
  expect(readCommands("/continue", "text")).toEqual({ commands: [], rest: "/continue" });
  expect(readCommands("/formal", "line")).toEqual({ commands: [], rest: "/formal" });
  expect(readCommands("/outline seeds to buy", "line")).toEqual({ commands: ["outline"], rest: "seeds to buy" });
  for (const id of commandIds) {
    expect(commandNamed(id, commands[id].place), id).toBe(id);
    expect(commandNamed(id, commands[id].place === "text" ? "line" : "text"), id).toBeUndefined();
  }
});

test("the first turn on an empty line writes there; a refinement, of anything, edits text", () => {
  const line = { from: 3, to: 3, emptyLine: true as const }, text = { from: 0, to: 9 };
  expect([commandPlace(line, 0), commandPlace(line, 1), commandPlace(text, 0), commandPlace(text, 2)]).toEqual(["line", "text", "text", "text"]);
});
