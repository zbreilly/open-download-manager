// The two halves of a .odmtheme file, as vite.config.ts serves them.

/** The file's profile, as written: pass it through `sanitizeProfile`. */
declare module '*.odmtheme?profile' {
  const profile: unknown;
  export default profile;
}

/** The file's pictures and fonts: asset id → data: URL. */
declare module '*.odmtheme?assets' {
  const assets: Record<string, string>;
  export default assets;
}
