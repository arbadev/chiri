import { expect, test } from "vitest";
import { matching, typedName } from "../../../src/adapters/inbound/editor/suggestion/command-names";

test("the list follows a slash name being typed at the start, or after commands, and nowhere else", () => {
  expect(typedName("/", "text")).toEqual({ head: "", word: "" });
  expect(typedName("/sho", "text")).toEqual({ head: "", word: "sho" });
  expect(typedName("/formal /sho", "text")).toEqual({ head: "/formal ", word: "sho" });
  for (const value of ["", "/formal ", "/formal keep", "keep /sho", "/zz /sho", "/sh-", "a/b"]) expect(typedName(value, "text"), value).toBeNull();
  expect(typedName("/continue /", "line")).toEqual({ head: "/continue ", word: "" });
  expect(typedName("/formal /", "line")).toBeNull();
});

test("a name narrows the commands for its place by any of their names", () => {
  expect(matching("", "line")).toEqual(["continue", "summary", "outline"]);
  expect(matching("sh", "text")).toEqual(["shorten"]);
  expect(matching("Pro", "text")).toEqual(["fix"]);
  expect(matching("l", "text")).toEqual(["bullets"]);
  expect(matching("tl", "line")).toEqual(["summary"]);
  expect(matching("c", "text")).toEqual(["confident"]);
  expect(matching("zz", "text")).toEqual([]);
});
