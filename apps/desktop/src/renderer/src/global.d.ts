/// <reference types="vite/client" />
import type { RaagBridge } from '@raag/shared';

declare global {
  interface Window {
    readonly raag: RaagBridge;
  }
}

export {};
