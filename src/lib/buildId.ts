/**
 * Identifies one deploy. The study page carries it and `version.json` publishes it, so an installed
 * app can tell it is running an older build (see appUpdate.ts). Build time only: never import it
 * from browser code, or every deploy would change the hash of every chunk that imports it.
 */
export const BUILD_ID = process.env.GITHUB_SHA || "development";
