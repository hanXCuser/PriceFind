import { Stack, useRouter, useSegments } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { View, ActivityIndicator, StyleSheet } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { ListProvider } from '@/contexts/ListContext';
import { FavouritesProvider } from '@/contexts/FavouritesContext';
import { AuthProvider, useAuth } from '@/contexts/AuthContext';
import { ThemeProvider } from '@/contexts/ThemeContext';

function RootLayoutNav() {
  const router = useRouter();
  const segments = useSegments();
  const { session, isLoading: authLoading, isRecoveryMode } = useAuth();
  const [hasSeenOnboarding, setHasSeenOnboarding] = useState<boolean | null>(null);
  const alreadyRedirected = useRef(false);

  useEffect(() => {
    AsyncStorage.getItem('hasSeenOnboarding').then((value) => {
      setHasSeenOnboarding(value === 'true');
    });
  }, []);

  useEffect(() => {
    if (authLoading || hasSeenOnboarding === null) return;

    const segment = segments[0] as string | undefined;
    const inOnboarding = segment === 'onboarding';
    const inAuth = segment === 'login' || segment === 'signup';
    const inResetPassword = segment === 'reset-password';

    if (alreadyRedirected.current) return;

    if (isRecoveryMode && !inResetPassword) {
      alreadyRedirected.current = true;
      router.replace('/reset-password');
      return;
    }

    if (!session && !inOnboarding && !inAuth) {
      alreadyRedirected.current = true;
      router.replace('/onboarding');
      return;
    }

    if (session && (inAuth || inOnboarding)) {
      alreadyRedirected.current = true;
      router.replace('/(tabs)');
      return;
    }

    const timeout = setTimeout(() => {
      alreadyRedirected.current = false;
    }, 300);

    return () => clearTimeout(timeout);
  }, [authLoading, hasSeenOnboarding, router, segments, session]);

  if (authLoading || hasSeenOnboarding === null) {
    return (
      <View style={styles.loadingContainer}>
        <ActivityIndicator size="large" color="#111" />
      </View>
    );
  }

  return (
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Screen name="onboarding" />
      <Stack.Screen name="login" />
      <Stack.Screen name="signup" />
      <Stack.Screen name="reset-password" />
      <Stack.Screen name="(tabs)" />
    </Stack>
  );
}

export default function RootLayout() {
  return (
    <AuthProvider>
      <ThemeProvider>
        <FavouritesProvider>
          <ListProvider>
            <RootLayoutNav />
          </ListProvider>
        </FavouritesProvider>
      </ThemeProvider>
    </AuthProvider>
  );
}

const styles = StyleSheet.create({
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#fff',
  },
});
