import { AppProviders, AppRoot, type AppServices } from '@raag/ui';

/** The renderer root. All services are created by the entry point (main.tsx) from `window.raag`. */
export function App({ services }: { services: AppServices }) {
  return (
    <AppProviders services={services}>
      <AppRoot />
    </AppProviders>
  );
}
