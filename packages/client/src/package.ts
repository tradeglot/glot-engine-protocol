// `package/pack` (spec §4): manifest and entries of a `.glotpkg` source package (TGS-3). The front
// end writes the ZIP and the developer signature.

export interface PackParams {
  entry: string;
  /** `owner/name`, lower case. */
  name: string;
  /** Semantic version. */
  version: string;
  license?: string;
  runTests?: boolean;
}

export interface GlotpkgEntry {
  path: string;
  sha256: string;
  size: number;
}

export interface GlotpkgManifest {
  format: "glotpkg/1";
  name: string;
  version: string;
  kind: string;
  glot: string;
  compiler: { version: string; bytecodeVersion: number; tzdata: string; currencyTable: string };
  entry: string;
  declaration: Record<string, string | boolean>;
  inputs: { name: string; type: string; default: string | number | boolean }[];
  entries: GlotpkgEntry[];
  tests: { count: number };
  license: string;
  encryption: "none";
  [key: string]: unknown;
}

export interface PackResult {
  manifest: GlotpkgManifest;
  packageHash: string;
  entries: { path: string; content: string }[];
}
