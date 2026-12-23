import { readFileSync, renameSync, rmSync, writeFileSync, existsSync } from "node:fs";
import type { DesktopKeys } from "../../core/desktop";

export interface Cipher {
  encryptString(text: string): Buffer;
  decryptString(data: Buffer): string;
}

const NONE: DesktopKeys = { anthropicKey: "", openaiKey: "" };

/** AI keys on disk, encrypted. The plain text is only ever in memory. */
export class KeyStore {
  private keys: DesktopKeys | null = null;
  /** A file is there but could not be opened, such as when the keychain prompt was refused. */
  private locked = false;

  constructor(private file: string, private cipher: Cipher) {}

  load(): DesktopKeys {
    if (this.keys) return this.keys;
    this.keys = NONE;
    if (existsSync(this.file)) {
      try {
        this.keys = { ...NONE, ...(JSON.parse(this.cipher.decryptString(readFileSync(this.file))) as DesktopKeys) };
      } catch {
        this.locked = true;
      }
    }
    return this.keys;
  }

  save(next: DesktopKeys): void {
    const now = this.load();
    if (next.anthropicKey === now.anthropicKey && next.openaiKey === now.openaiKey) return;
    const empty = !next.anthropicKey && !next.openaiKey;
    // Changing another setting while locked must not wipe keys that are still in the file.
    if (this.locked && empty) return;
    if (empty) {
      rmSync(this.file, { force: true });
    } else {
      const data = this.cipher.encryptString(JSON.stringify(next));
      writeFileSync(`${this.file}.new`, data, { mode: 0o600 });
      renameSync(`${this.file}.new`, this.file);
    }
    this.keys = { ...next };
    this.locked = false;
  }
}
