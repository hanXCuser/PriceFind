import AsyncStorage from '@react-native-async-storage/async-storage';

export type PriceAlert = {
  productId: number;
  productName: string;
  targetPrice?: number;
  createdAt: string;
};

const STORAGE_KEY = 'pricefind:price-alerts';

export async function getPriceAlerts(): Promise<PriceAlert[]> {
  try {
    const raw = await AsyncStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export async function savePriceAlert(alert: PriceAlert) {
  const alerts = await getPriceAlerts();
  const next = alerts.filter((item) => item.productId !== alert.productId);
  next.unshift(alert);
  await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  return next;
}

export async function removePriceAlert(productId: number) {
  const alerts = await getPriceAlerts();
  const next = alerts.filter((item) => item.productId !== productId);
  await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  return next;
}

export async function hasPriceAlert(productId: number) {
  const alerts = await getPriceAlerts();
  return alerts.some((item) => item.productId === productId);
}
