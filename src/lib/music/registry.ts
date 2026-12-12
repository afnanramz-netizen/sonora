import type { MusicCatalogProvider } from "./provider";
import type { MusicProviderId } from "./types";

export class MusicProviderNotConfiguredError extends Error {
  constructor(providerId: MusicProviderId) {
    super(`No music provider is registered with id "${providerId}".`);
    this.name = "MusicProviderNotConfiguredError";
  }
}

export interface MusicProviderRegistry {
  register(provider: MusicCatalogProvider): void;
  get(id: MusicProviderId): MusicCatalogProvider | undefined;
  /** Like get(), but throws when the provider is not registered. */
  require(id: MusicProviderId): MusicCatalogProvider;
  list(): readonly MusicCatalogProvider[];
}

export function createMusicProviderRegistry(): MusicProviderRegistry {
  const providers = new Map<MusicProviderId, MusicCatalogProvider>();

  return {
    register(provider) {
      if (providers.has(provider.id)) {
        throw new Error(`Music provider "${provider.id}" is already registered.`);
      }
      providers.set(provider.id, provider);
    },
    get: (id) => providers.get(id),
    require(id) {
      const provider = providers.get(id);
      if (!provider) throw new MusicProviderNotConfiguredError(id);
      return provider;
    },
    list: () => [...providers.values()],
  };
}

/**
 * The app-wide registry. It is empty on purpose: no provider has been chosen
 * or licensed yet, so SONORA cannot play any music.
 */
export const musicProviders = createMusicProviderRegistry();
