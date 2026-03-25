import AsyncStorage from '@react-native-async-storage/async-storage';

export const STORE_OPTIONS = ['Intermart', 'Winners', 'Super U'] as const;

export type UserPreferences = {
  preferredStores: string[];
  maxDistanceKm: number;
  favouriteCategories: string[];
};

const STORAGE_KEY = 'pricefind:user-preferences';

export const DEFAULT_PREFERENCES: UserPreferences = {
  preferredStores: [],
  maxDistanceKm: 8,
  favouriteCategories: [],
};

export async function getUserPreferences(): Promise<UserPreferences> {
  try {
    const raw = await AsyncStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_PREFERENCES;
    const parsed = JSON.parse(raw);
    return {
      preferredStores: Array.isArray(parsed?.preferredStores) ? parsed.preferredStores : [],
      maxDistanceKm: Number(parsed?.maxDistanceKm) || DEFAULT_PREFERENCES.maxDistanceKm,
      favouriteCategories: Array.isArray(parsed?.favouriteCategories) ? parsed.favouriteCategories : [],
    };
  } catch {
    return DEFAULT_PREFERENCES;
  }
}

export async function saveUserPreferences(preferences: UserPreferences) {
  await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(preferences));
}
