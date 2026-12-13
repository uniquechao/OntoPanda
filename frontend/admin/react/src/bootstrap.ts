import {
  configureAdminRuntime, configureQueryClient, coreResources, initI18n,
  useAuthStore, usePreferencesStore, useUserStore,
} from '@go-wind/admin-react';
import { resources, allNamespaces } from '@/locales';
import { useTabsStore } from '@/stores/tabs';

export async function bootstrap() {
  configureAdminRuntime({ isDev: import.meta.env.DEV, apiBaseUrl: import.meta.env.VITE_API_URL });
  configureQueryClient({ isDev: import.meta.env.DEV });
  useAuthStore.getState().$reset();
  useUserStore.getState().$reset();
  useTabsStore.setState({ tabs: [] });
  const { preferences, setPreferences } = usePreferencesStore.getState();
  setPreferences({
    app: { name: 'OntoPanda', accessMode: 'frontend', enableRefreshToken: false, enableCheckUpdates: false },
    sidebar: { expandOnHover: false, hidden: false, enable: true },
    footer: { enable: false },
  });
  const merged = {
    'zh-CN': { ...coreResources['zh-CN'], ...resources['zh-CN'] },
    'en-US': { ...coreResources['en-US'], ...resources['en-US'] },
  } as Record<string, Record<string, Record<string, unknown>>>;
  await initI18n(preferences.app.locale, {
    resources: merged, namespaces: Object.keys(merged['zh-CN'] ?? allNamespaces),
    missingKeyWarn: import.meta.env.DEV,
  });
}
