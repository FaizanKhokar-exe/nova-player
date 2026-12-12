/** v0.15.2: app updates from GitHub Releases. The window only ever sees this small status; main does the checking and downloading. */
export interface UpdateStatusDto {
  /**
   * `unsupported`: a development run or a portable copy, where updating itself makes no sense.
   * `none`: you already have the newest version. `ready`: downloaded, installs when you restart.
   * `installing`: the app is about to close and restart into the new version.
   */
  readonly state: 'unsupported' | 'idle' | 'checking' | 'none' | 'available' | 'downloading' | 'ready' | 'installing' | 'error';
  readonly currentVersion: string;
  /** The newer version, once one is found. */
  readonly version?: string;
  /** The real size of THIS update's download (only the changed parts when RAAG Player can do that). Known once the download starts; never the whole installer's size. */
  readonly totalBytes?: number;
  readonly sizeKind?: 'update';
  /** "What's new": the release notes as plain text (no markup), when the release has any. */
  readonly notes?: string;
  readonly downloadedBytes?: number;
  readonly bytesPerSecond?: number;
  /** 0..100 while downloading. */
  readonly percent?: number;
  /** A short, human sentence for `error`. */
  readonly message?: string;
}
