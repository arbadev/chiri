export function raceDatabaseUrl(input: string | undefined) {
  const url = input && URL.canParse(input) ? new URL(input) : null;
  // The driver forwards URL parameters as startup options; don't let one override the disposable database.
  if (!url || !["postgres:", "postgresql:"].includes(url.protocol) || url.pathname !== "/chiri_race_test" || url.search || url.hash) {
    throw new Error("Point DATABASE_URL at a disposable database named chiri_race_test, without query parameters");
  }
  return url.href;
}
