import type { UpdateStatusDto } from '@raag/shared';

interface UpdateInfoLike {
  version: string;
  /** electron-updater gives the GitHub release body as a string, or (several versions) a list of `{ version, note }`. */
  releaseNotes?: string | ReadonlyArray<{ version?: string | undefined; note?: string | null | undefined }> | null | undefined;
}

/** The few things we use from `electron-updater`'s `autoUpdater`, so the logic can be tested without Electron or a network. */
export interface UpdaterPort {
  checkForUpdates(): Promise<unknown>;
  downloadUpdate(): Promise<unknown>;
  quitAndInstall(isSilent: boolean, isForceRunAfter: boolean): void;
  on(event: 'checking-for-update' | 'update-not-available', listener: () => void): unknown;
  on(event: 'update-available' | 'update-downloaded', listener: (info: UpdateInfoLike) => void): unknown;
  on(event: 'download-progress', listener: (progress: { percent: number; total?: number; transferred?: number; bytesPerSecond?: number }) => void): unknown;
  on(event: 'error', listener: (error: Error) => void): unknown;
}

export interface UpdateService {
  getStatus(): UpdateStatusDto;
  check(): Promise<UpdateStatusDto>;
  download(): Promise<UpdateStatusDto>;
  /** One click: looks for a newer version and, when there is one, starts downloading it. Still never installs by itself. */
  checkAndDownload(): Promise<UpdateStatusDto>;
  /**
   * Moves to `installing` straight away (so the window can say "Restarting…" and stay responsive), then quits and installs a
   * downloaded update (silent, then starts the app again). No-op unless one is ready.
   */
  install(): UpdateStatusDto;
}

/** How long we wait for GitHub before saying so. A hung connection must not leave "Checking…" on screen forever. */
export const CHECK_TIMEOUT_MS = 45_000;
/** The window gets this long to paint "Restarting…" before the app closes. */
export const INSTALL_PAINT_MS = 350;

/** Why an update failed, as one calm sentence (never a stack trace, URL or token). */
export function friendlyUpdateError(error: unknown): string {
  const text = error instanceof Error ? `${error.name} ${error.message}` : String(error);
  if (/timed out|timeout/i.test(text)) return 'The update server took too long to answer. Try again.';
  if (/ENOTFOUND|ECONNREFUSED|ECONNRESET|ETIMEDOUT|EAI_AGAIN|net::ERR|offline|network/i.test(text)) return 'Could not reach the update server. Check your internet connection.';
  if (/ENOSPC|no space/i.test(text)) return 'There is not enough free disk space to download the update.';
  if (/sha512|checksum|signature|integrity/i.test(text)) return 'The downloaded update did not pass its safety check, so it was discarded. Try again.';
  if (/404|latest\.yml|no published versions|not found/i.test(text)) return 'No update information has been published yet.';
  if (/403|rate limit/i.test(text)) return 'The update server is busy. Try again in a little while.';
  return 'The update check failed. Try again later.';
}

const MAX_NOTES_CHARS = 1500;

/**
 * "What's new" as plain text: HTML tags and entities removed, bullets kept, length capped. The window shows it as text only
 * (never as markup), so nothing in a release body can run or load anything.
 */
export function notesOf(info: UpdateInfoLike): string | undefined {
  const raw = info.releaseNotes;
  const joined = typeof raw === 'string' ? raw : Array.isArray(raw) ? raw.map((entry) => entry.note ?? '').join('\n\n') : '';
  const text = joined
    .replace(/<\s*br\s*\/?>/gi, '\n')
    .replace(/<\/(p|li|h[1-6]|div|ul|ol)>/gi, '\n')
    .replace(/<li[^>]*>/gi, '- ')
    .replace(/<[^>]*>/g, '')
    .replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&')
    .replace(/^#{1,6}\s*/gm, '')
    .replace(/\*\*|__|`/g, '')
    .replace(/\r/g, '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  if (text === '') return undefined;
  return text.length > MAX_NOTES_CHARS ? `${text.slice(0, MAX_NOTES_CHARS).trimEnd()}…` : text;
}

function withTimeout<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('The update request timed out')), ms);
  });
  return Promise.race([work, timeout]).finally(() => {
    if (timer !== undefined) clearTimeout(timer);
  });
}

/**
 * Keeps one honest status for the window. Nothing downloads without a click (`download`), and installing needs a downloaded update.
 * `updater` is undefined where updating is not possible (development, tests, a build that is not installed).
 */
export function createUpdateService(deps: {
  readonly updater: UpdaterPort | undefined;
  readonly currentVersion: string;
  /** Test seam: how the pause before quitting is scheduled. */
  readonly schedule?: (run: () => void, ms: number) => void;
  readonly checkTimeoutMs?: number;
}): UpdateService {
  const { updater, currentVersion } = deps;
  const schedule = deps.schedule ?? ((run, ms) => void setTimeout(run, ms));
  const checkTimeoutMs = deps.checkTimeoutMs ?? CHECK_TIMEOUT_MS;
  let status: UpdateStatusDto = { state: updater === undefined ? 'unsupported' : 'idle', currentVersion };
  /** What the last check found, so a failed download can be retried with one click instead of a new check. */
  let found: { version: string; notes: string | undefined } | undefined;
  const set = (next: Omit<UpdateStatusDto, 'currentVersion'>): void => {
    const notes = found?.notes;
    const withNotes = notes !== undefined && next.notes === undefined && found?.version === next.version && next.state !== 'none';
    status = { currentVersion, ...next, ...(withNotes && { notes }) };
  };
  const availableStatus = (): Omit<UpdateStatusDto, 'currentVersion'> => (found === undefined ? { state: 'available' } : { state: 'available', version: found.version });
  if (updater !== undefined) {
    updater.on('checking-for-update', () => set({ state: 'checking' }));
    updater.on('update-not-available', () => { found = undefined; set({ state: 'none' }); });
    updater.on('update-available', (info) => {
      found = { version: info.version, notes: notesOf(info) };
      set(availableStatus());
    });
    updater.on('download-progress', (p) => {
      const total = typeof p.total === 'number' && p.total > 0 ? p.total : undefined;
      set({
        state: 'downloading',
        ...(status.version !== undefined && { version: status.version }),
        percent: Math.max(0, Math.min(100, Math.round(p.percent))),
        ...(total !== undefined && { totalBytes: total, sizeKind: 'update' as const }),
        ...(typeof p.transferred === 'number' && { downloadedBytes: Math.max(0, p.transferred) }),
        ...(typeof p.bytesPerSecond === 'number' && p.bytesPerSecond > 0 && { bytesPerSecond: p.bytesPerSecond }),
      });
    });
    updater.on('update-downloaded', (info) => set({ state: 'ready', version: info.version, percent: 100, ...(status.sizeKind === 'update' && status.totalBytes !== undefined && { totalBytes: status.totalBytes, sizeKind: 'update' as const }) }));
    updater.on('error', (error) => set({ state: 'error', message: friendlyUpdateError(error), ...(found !== undefined && { version: found.version }) }));
  }
  const busy = (): boolean => status.state === 'checking' || status.state === 'downloading' || status.state === 'installing';

  const service: UpdateService = {
    getStatus: () => status,
    async check() {
      if (updater === undefined || busy() || status.state === 'ready') return status;
      set({ state: 'checking' });
      try {
        await withTimeout(updater.checkForUpdates(), checkTimeoutMs);
      } catch (error) {
        set({ state: 'error', message: friendlyUpdateError(error) });
      }
      return status;
    },
    async download() {
      // From "available", or from "error" when a download failed after an update was found: one click retries it.
      const retry = status.state === 'error' && found !== undefined;
      if (updater === undefined || (status.state !== 'available' && !retry)) return status;
      const version = found?.version ?? status.version;
      // No size yet: the whole installer is NOT what gets downloaded, and the real (differential) size is known only once it starts.
      set({ state: 'downloading', ...(version !== undefined && { version }), percent: 0 });
      try {
        await updater.downloadUpdate();
      } catch (error) {
        set({ state: 'error', message: friendlyUpdateError(error), ...(version !== undefined && { version }) });
      }
      return status;
    },
    async checkAndDownload() {
      if (updater === undefined) return status;
      if (status.state === 'available' || (status.state === 'error' && found !== undefined)) return service.download();
      if (busy() || status.state === 'ready') return status;
      const checked = await service.check();
      return checked.state === 'available' ? service.download() : checked;
    },
    install() {
      if (updater === undefined || status.state !== 'ready') return status;
      const ready = status;
      set({ state: 'installing', ...(ready.version !== undefined && { version: ready.version }), percent: 100 });
      schedule(() => {
        try {
          updater.quitAndInstall(true, true);
        } catch (error) {
          set({ state: 'error', message: friendlyUpdateError(error) });
        }
      }, INSTALL_PAINT_MS);
      return status;
    },
  };
  return service;
}
