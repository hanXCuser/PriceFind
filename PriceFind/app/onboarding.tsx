import { useRouter } from 'expo-router';
import React, { useMemo, useState } from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { DEFAULT_PREFERENCES, saveUserPreferences, STORE_OPTIONS } from '@/utils/preferences';

const DISTANCE_OPTIONS = [3, 5, 8, 12];
const CATEGORY_OPTIONS = ['Dairy', 'Bakery', 'Frozen', 'Beverages'];

export default function OnboardingScreen() {
  const router = useRouter();
  const [preferredStores, setPreferredStores] = useState<string[]>([]);
  const [maxDistanceKm, setMaxDistanceKm] = useState(DEFAULT_PREFERENCES.maxDistanceKm);
  const [favouriteCategories, setFavouriteCategories] = useState<string[]>([]);

  const toggleStore = (store: string) => {
    setPreferredStores((prev) =>
      prev.includes(store) ? prev.filter((item) => item !== store) : [...prev, store]
    );
  };

  const toggleCategory = (category: string) => {
    setFavouriteCategories((prev) =>
      prev.includes(category) ? prev.filter((item) => item !== category) : [...prev, category]
    );
  };

  const primaryAction = useMemo(
    () => async (route: '/signup' | '/login') => {
      await saveUserPreferences({ preferredStores, maxDistanceKm, favouriteCategories });
      await AsyncStorage.setItem('hasSeenOnboarding', 'true');
      router.replace(route);
    },
    [favouriteCategories, maxDistanceKm, preferredStores, router]
  );

  return (
    <View style={styles.container}>
      <View style={styles.topGlow} />
      <View style={styles.secondaryGlow} />
      <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
        <View style={styles.center}>
          <View style={styles.heroCard}>
            <Text style={styles.eyebrow}>Mauritius grocery planning</Text>
            <Text style={styles.logo}>PriceFind</Text>
            <Text style={styles.title}>Find the best deals your way</Text>
            <Text style={styles.subtitle}>
              Choose your favourite retailers, set how far you are willing to travel, and start with a setup that stays simple.
            </Text>
          </View>

          <View style={styles.panel}>
            <View style={styles.section}>
              <Text style={styles.sectionTitle}>Preferred stores</Text>
              <View style={styles.chipRow}>
                {STORE_OPTIONS.map((store) => {
                  const selected = preferredStores.includes(store);
                  return (
                    <TouchableOpacity key={store} style={[styles.chip, styles.storeChip, selected && styles.chipActive]} onPress={() => toggleStore(store)}>
                      <Text style={[styles.chipText, selected && styles.chipTextActive]}>{store}</Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </View>

            <View style={styles.section}>
              <Text style={styles.sectionTitle}>How far will you travel?</Text>
              <View style={styles.chipRow}>
                {DISTANCE_OPTIONS.map((distance) => {
                  const selected = maxDistanceKm === distance;
                  return (
                    <TouchableOpacity key={distance} style={[styles.chip, styles.distanceChip, selected && styles.chipActive]} onPress={() => setMaxDistanceKm(distance)}>
                      <Text style={[styles.chipText, selected && styles.chipTextActive]}>{distance} km</Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </View>

            <View style={styles.sectionLast}>
              <Text style={styles.sectionTitle}>Favourite categories</Text>
              <View style={styles.chipRow}>
                {CATEGORY_OPTIONS.map((category) => {
                  const selected = favouriteCategories.includes(category);
                  return (
                    <TouchableOpacity key={category} style={[styles.chip, styles.categoryChip, selected && styles.chipActive]} onPress={() => toggleCategory(category)}>
                      <Text style={[styles.chipText, selected && styles.chipTextActive]}>{category}</Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </View>
          </View>

          <View style={styles.buttonsRow}>
            <TouchableOpacity style={[styles.button, styles.signup]} onPress={() => primaryAction('/signup')}>
              <Text style={styles.buttonText}>Sign Up</Text>
            </TouchableOpacity>

            <TouchableOpacity style={[styles.button, styles.login]} onPress={() => primaryAction('/login')}>
              <Text style={[styles.buttonText, styles.loginText]}>Log In</Text>
            </TouchableOpacity>
          </View>
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#f6f3ee',
  },
  topGlow: {
    position: 'absolute',
    top: -90,
    left: -40,
    width: 240,
    height: 240,
    borderRadius: 120,
    backgroundColor: '#c7e7df',
    opacity: 0.8,
  },
  secondaryGlow: {
    position: 'absolute',
    top: 120,
    right: -70,
    width: 220,
    height: 220,
    borderRadius: 110,
    backgroundColor: '#f2d7bf',
    opacity: 0.55,
  },
  scrollContent: {
    flexGrow: 1,
    paddingVertical: 32,
  },
  center: {
    flexGrow: 1,
    paddingHorizontal: 22,
    justifyContent: 'center',
  },
  heroCard: {
    backgroundColor: 'rgba(255,255,255,0.72)',
    borderRadius: 28,
    paddingHorizontal: 22,
    paddingVertical: 26,
    marginBottom: 18,
    borderWidth: 1,
    borderColor: 'rgba(17,17,17,0.06)',
  },
  eyebrow: {
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 1,
    textTransform: 'uppercase',
    color: '#0f766e',
    textAlign: 'center',
    marginBottom: 10,
  },
  logo: {
    fontSize: 40,
    fontWeight: '900',
    textAlign: 'center',
    color: '#111',
    marginBottom: 10,
  },
  title: {
    fontSize: 28,
    lineHeight: 34,
    fontWeight: '800',
    textAlign: 'center',
    color: '#111',
    marginBottom: 10,
  },
  subtitle: {
    fontSize: 15,
    lineHeight: 23,
    color: '#5f6672',
    textAlign: 'center',
  },
  panel: {
    backgroundColor: '#fffdf9',
    borderRadius: 28,
    paddingHorizontal: 18,
    paddingVertical: 20,
    borderWidth: 1,
    borderColor: '#ebe5dc',
    shadowColor: '#8b6f47',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.06,
    shadowRadius: 18,
    elevation: 3,
  },
  section: {
    marginBottom: 18,
  },
  sectionLast: {
    marginBottom: 4,
  },
  sectionTitle: {
    fontSize: 15,
    fontWeight: '800',
    color: '#111',
    marginBottom: 10,
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  chip: {
    minHeight: 48,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: '#d9dfeb',
    backgroundColor: '#f8fafc',
    justifyContent: 'center',
    alignItems: 'center',
  },
  storeChip: {
    minWidth: 124,
  },
  distanceChip: {
    minWidth: 94,
  },
  categoryChip: {
    minWidth: 112,
  },
  chipActive: {
    backgroundColor: '#111',
    borderColor: '#111',
  },
  chipText: {
    color: '#111',
    fontWeight: '700',
    fontSize: 14,
  },
  chipTextActive: {
    color: '#fff',
  },
  buttonsRow: {
    flexDirection: 'row',
    gap: 12,
    marginTop: 18,
  },
  button: {
    paddingVertical: 15,
    paddingHorizontal: 28,
    borderRadius: 14,
    minWidth: 120,
    alignItems: 'center',
    flex: 1,
  },
  signup: {
    backgroundColor: '#111',
    shadowColor: '#111',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.16,
    shadowRadius: 18,
    elevation: 4,
  },
  login: {
    backgroundColor: 'rgba(255,255,255,0.78)',
    borderWidth: 2,
    borderColor: '#111',
  },
  buttonText: {
    color: '#fff',
    fontWeight: '800',
    fontSize: 16,
  },
  loginText: {
    color: '#111',
  },
});
