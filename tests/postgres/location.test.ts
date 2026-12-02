import { expect, test } from "vitest";
import { raceDatabaseUrl } from "./location";

test("the race proof accepts only the disposable target, with no startup overrides", () => {
  const target = "postgres://localhost/chiri_race_test";
  expect(raceDatabaseUrl(target)).toBe(target);
  for (const other of [undefined, "invalid", "postgres://localhost/chiri", `${target}?database=other`, `https://localhost/chiri_race_test`]) {
    expect(() => raceDatabaseUrl(other)).toThrow("disposable database");
  }
});
