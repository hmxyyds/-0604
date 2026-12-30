declare module 'node:fs' {
  export function readdirSync(dir: string): string[];
  export function existsSync(filePath: string): boolean;
  export function statSync(filePath: string): { size: number };
  export function readFileSync(filePath: string): {
    length: number;
    readUInt32LE(offset: number): number;
    toString(encoding: string, start?: number, end?: number): string;
  };
  const fs: {
    readdirSync: typeof readdirSync;
    existsSync: typeof existsSync;
    statSync: typeof statSync;
    readFileSync: typeof readFileSync;
  };
  export default fs;
}

declare module 'node:path' {
  export function resolve(...segments: string[]): string;
  export function join(...segments: string[]): string;
  export function basename(p: string): string;
  const path: {
    resolve: typeof resolve;
    join: typeof join;
    basename: typeof basename;
  };
  export default path;
}

declare const process: {
  cwd(): string;
};
