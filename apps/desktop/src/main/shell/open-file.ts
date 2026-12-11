import path from 'node:path';

/**
 * "Open with Nova Player" (v0.11.3). Windows starts the app with the file's path as an argument (or hands it to the running
 * instance as a second launch); this turns that path into "play this track":
 *  1. the file must be a supported audio file that exists;
 *  2. if the library already has it, that track plays;
 *  3. if it sits in a library folder the library has not scanned yet, that folder is rescanned and the track plays;
 *  4. otherwise (v0.24.0) it is NOT played and no folder is added behind the user's back: the outcome is 'not-in-library' and the
 *     player tells the user to add the folder.
 * Electron-free (everything is injected), so the rules are unit-tested. The renderer never sees the path: it is only told which track to play.
 */

export interface OpenFileLibrary {
  listTracks(): readonly { readonly id: string; readonly sourcePath: string }[];
  listRoots(): Promise<readonly { readonly id: string; readonly path: string }[]>;
  addRoot(folderPath: string): Promise<{ readonly id: string; readonly path: string }>;
  startScan(request?: { readonly rootId?: string }): unknown;
  /** Whether a scan is running right now. */
  scanning(): boolean;
  /** Calls back once when the running (or next) scan finishes; returns the cancel function. */
  onceScanFinished(listener: () => void): () => void;
}

export type OpenOutcome = 'playing' | 'not-in-library' | 'not-audio' | 'missing' | 'not-found' | 'failed';

export interface FileOpenerDependencies {
  readonly library: OpenFileLibrary;
  readonly isAudioFile: (fileName: string) => boolean;
  /** Real path of an existing FILE, or undefined (missing / a folder / unreadable). */
  readonly resolveFile: (filePath: string) => Promise<string | undefined>;
  /** Tell the player to play this track. Returns whether it was delivered. */
  readonly play: (trackId: string) => boolean;
  /** Tell the user the file is not in the library (only its display name). */
  readonly notInLibrary: (name: string) => void;
  /** Bring the window forward. */
  readonly show: () => void;
  readonly caseInsensitive: boolean;
  readonly scanTimeoutMs?: number;
  readonly log: (message: string, error: unknown) => void;
}

/** The first command-line argument that names an audio file (flags and the program itself are skipped). */
export function audioPathFromArgs(args: readonly string[], isAudioFile: (fileName: string) => boolean): string | undefined {
  return args.find((arg) => typeof arg === 'string' && arg.length > 0 && !arg.startsWith('-') && !arg.startsWith('--') && isAudioFile(arg) && path.isAbsolute(arg));
}

export function createFileOpener(dependencies: FileOpenerDependencies): { open(rawPath: string): Promise<OpenOutcome> } {
  const { library, isAudioFile, resolveFile, play, show, notInLibrary, caseInsensitive, log } = dependencies;
  const scanTimeoutMs = dependencies.scanTimeoutMs ?? 120_000;
  const norm = (value: string): string => (caseInsensitive ? path.resolve(value).toLowerCase() : path.resolve(value));
  const find = (real: string): string | undefined => {
    const wanted = norm(real);
    return library.listTracks().find((track) => norm(track.sourcePath) === wanted)?.id;
  };
  const waitForScan = (): Promise<void> =>
    new Promise((resolve) => {
      const cancel = library.onceScanFinished(() => {
        clearTimeout(timer);
        resolve();
      });
      const timer = setTimeout(() => {
        cancel();
        resolve();
      }, scanTimeoutMs);
    });
  const inside = (folder: string, file: string): boolean => {
    const rel = path.relative(norm(folder), norm(file));
    return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
  };

  return {
    async open(rawPath) {
      try {
        if (!isAudioFile(rawPath)) return 'not-audio';
        const real = await resolveFile(rawPath);
        if (real === undefined) return 'missing';
        show();
        const known = find(real);
        if (known !== undefined) return play(known) ? 'playing' : 'failed';

        // Not known yet: if a library folder covers it, that folder is rescanned (new file); if none does, the user is told what to do.
        const roots = await library.listRoots();
        const covering = roots.find((root) => inside(root.path, real));
        if (library.scanning()) await waitForScan();
        const again = find(real);
        if (again !== undefined) return play(again) ? 'playing' : 'failed';
        if (covering === undefined) {
          notInLibrary(path.basename(real));
          return 'not-in-library';
        }
        const finished = waitForScan();
        library.startScan({ rootId: covering.id });
        await finished;
        const added = find(real);
        if (added === undefined) return 'not-found';
        return play(added) ? 'playing' : 'failed';
      } catch (error) {
        log('[nova] could not open the file:', error);
        return 'failed';
      }
    },
  };
}
