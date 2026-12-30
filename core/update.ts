/** Updating Atelier itself: what the page is told, whichever copy it's in. */
export interface UpdateRun {
  id: string;
  state: "running" | "done" | "failed";
  message: string;
}

export interface UpdateStatus {
  /** "local": the copy in a folder on this computer. "site": the live site, which only needs a reload. */
  kind: "local" | "site";
  available: boolean;
  /** GitHub answered and this copy follows it, so "not available" really means up to date. */
  checked?: boolean;
  /** The version waiting, such as "0.2.0". */
  version?: string;
  /** The live site: the commit it's running now. */
  commit?: string;
  /** The last update on this computer, so a page that comes back can say how it went. */
  run?: UpdateRun | null;
}
