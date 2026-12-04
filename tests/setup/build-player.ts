// Builds the player bundle once before the suite, so rendering tests use the real artifact.
export default async function setup(): Promise<void> {
  // @ts-expect-error: plain ESM build script without type declarations
  const { buildPlayer } = await import("../../scripts/build-player.mjs");
  await buildPlayer({ minify: true });
}
