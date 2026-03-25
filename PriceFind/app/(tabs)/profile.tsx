import React, { useState, useEffect, useMemo } from 'react';
import {
  View,
  Text,
  TextInput,
  Switch,
  TouchableOpacity,
  StyleSheet,
  ScrollView,
  Alert,
  ActivityIndicator,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useAuth } from '@/contexts/AuthContext';
import { useTheme } from '@/contexts/ThemeContext';
import { Colors } from '@/constants/theme';
import { useRouter } from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase } from '@/lib/supabase';
import { getPriceAlerts } from '@/utils/alerts';
import { getUserPreferences, saveUserPreferences, STORE_OPTIONS } from '@/utils/preferences';

export default function ProfileSettings() {
  const { signOut, user } = useAuth();
  const { isDarkMode, toggleTheme, colorScheme } = useTheme();
  const colors = Colors[colorScheme];
  const styles = useMemo(() => createStyles(colors), [colors]);
  const router = useRouter();
  const [notificationsEnabled, setNotificationsEnabled] = useState(true);
  const [emailNotifications, setEmailNotifications] = useState(true);
  const [priceDropAlerts, setPriceDropAlerts] = useState(true);
  const [userData, setUserData] = useState<any>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [alertCount, setAlertCount] = useState(0);
  const [preferredStores, setPreferredStores] = useState<string[]>([]);
  const [maxDistanceKm, setMaxDistanceKm] = useState(8);

  useEffect(() => {
    const fetchUserData = async () => {
      if (user?.id) {
        let { data, error } = await supabase
          .from('users')
          .select('*')
          .eq('auth_user_id', user.id)
          .maybeSingle();

        if (!data && !error && user.email) {
          const result = await supabase
            .from('users')
            .select('*')
            .eq('email', user.email)
            .maybeSingle();

          data = result.data;
          error = result.error;

          if (data) {
            await supabase
              .from('users')
              .update({ auth_user_id: user.id })
              .eq('email', user.email);
          }
        }

        if (error) {
          console.error('Error fetching user data:', error);
        } else if (data) {
          setUserData(data);
        }
      }
      setIsLoading(false);
    };

    fetchUserData();
    getPriceAlerts().then((alerts) => setAlertCount(alerts.length));
    getUserPreferences().then((prefs) => {
      setPreferredStores(prefs.preferredStores);
      setMaxDistanceKm(prefs.maxDistanceKm);
    });
  }, [user]);

  const handleLogout = async () => {
    try {
      await signOut();
      router.replace('/login');
    } catch (error) {
      console.error('Sign out error:', error);
      Alert.alert('Error', 'Failed to sign out. Please try again.');
    }
  };

  const displayName = userData?.first_name && userData?.last_name
    ? `${userData.first_name} ${userData.last_name}`
    : user?.user_metadata?.first_name && user?.user_metadata?.last_name
    ? `${user.user_metadata.first_name} ${user.user_metadata.last_name}`
    : 'Not set';

  const displayLocation = (() => {
    const metadataAddress = user?.user_metadata?.address;
    if (metadataAddress && !metadataAddress.includes('@')) {
      return metadataAddress;
    }

    const dbLocation = userData?.location;
    if (dbLocation && !dbLocation.includes('@')) {
      return dbLocation;
    }

    return 'Not set';
  })();

  return (
    <View style={styles.screen}>
      <View style={styles.topGlow} />
      <View style={styles.secondaryGlow} />
      <ScrollView contentContainerStyle={styles.container} showsVerticalScrollIndicator={false}>
        <View style={styles.heroCard}>
          <Text style={styles.eyebrow}>Account settings</Text>
          <Text style={styles.headerText}>Profile</Text>
          <Text style={styles.heroSubtitle}>Manage your account, shopping preferences, and alerts from one place.</Text>
        </View>

        <View style={styles.card}>
          <Text style={styles.cardTitle}>Account</Text>

          <View style={styles.inputGroup}>
            <Text style={styles.label}>Name</Text>
            {isLoading ? (
              <ActivityIndicator size="small" color={colors.text} />
            ) : (
              <TextInput value={displayName} style={styles.input} editable={false} />
            )}
          </View>

          <View style={styles.inputGroup}>
            <Text style={styles.label}>Email</Text>
            <TextInput value={user?.email || ''} editable={false} style={styles.inputDisabled} />
          </View>

          <View style={styles.inputGroup}>
            <Text style={styles.label}>Location</Text>
            <TextInput value={displayLocation} style={styles.input} editable={false} />
          </View>

          <TouchableOpacity style={styles.buttonOutline} onPress={() => Alert.alert('Change Password', 'Use the forgot password link on the login screen to receive the reset email.')}>
            <Feather name="lock" size={18} color={colors.text} style={styles.inlineIcon} />
            <Text style={styles.buttonText}>Change Password</Text>
          </TouchableOpacity>
        </View>

        <View style={styles.card}>
          <Text style={styles.cardTitle}>Appearance</Text>
          <View style={styles.row}>
            <View style={styles.rowLeft}>
              <Feather name={isDarkMode ? 'moon' : 'sun'} size={20} color={colors.textSecondary} style={styles.inlineIcon} />
              <Text style={styles.rowLabel}>Dark Mode</Text>
            </View>
            <Switch
              value={isDarkMode}
              onValueChange={toggleTheme}
              trackColor={{ false: colors.borderColor, true: colors.accentSecondary }}
              thumbColor={isDarkMode ? '#ffffff' : colors.card}
              ios_backgroundColor={colors.borderColor}
            />
          </View>
        </View>

        <View style={styles.card}>
          <Text style={styles.cardTitle}>Shopping Preferences</Text>
          <Text style={styles.helperText}>Preferred stores</Text>
          <View style={styles.chipRow}>
            {STORE_OPTIONS.map((store) => {
              const selected = preferredStores.includes(store);
              return (
                <TouchableOpacity
                  key={store}
                  style={[styles.prefChip, selected && styles.prefChipActive]}
                  onPress={async () => {
                    const next = selected
                      ? preferredStores.filter((item) => item !== store)
                      : [...preferredStores, store];
                    setPreferredStores(next);
                    await saveUserPreferences({ preferredStores: next, maxDistanceKm, favouriteCategories: [] });
                  }}
                >
                  <Text style={[styles.prefChipText, selected && styles.prefChipTextActive]}>{store}</Text>
                </TouchableOpacity>
              );
            })}
          </View>

          <Text style={[styles.helperText, styles.distanceLabel]}>Max shopping distance: {maxDistanceKm} km</Text>
          <View style={styles.chipRow}>
            {[3, 5, 8, 12].map((distance) => {
              const selected = maxDistanceKm === distance;
              return (
                <TouchableOpacity
                  key={distance}
                  style={[styles.prefChip, styles.distanceChip, selected && styles.prefChipActive]}
                  onPress={async () => {
                    setMaxDistanceKm(distance);
                    await saveUserPreferences({ preferredStores, maxDistanceKm: distance, favouriteCategories: [] });
                  }}
                >
                  <Text style={[styles.prefChipText, selected && styles.prefChipTextActive]}>{distance} km</Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </View>

        <View style={styles.card}>
          <Text style={styles.cardTitle}>Price Alerts</Text>
          <Text style={styles.alertCountText}>{alertCount} tracked product alert(s)</Text>
        </View>

        <View style={styles.card}>
          <Text style={styles.cardTitle}>Notifications</Text>

          <View style={styles.row}>
            <Text style={styles.rowLabel}>Price Drop Alerts</Text>
            <Switch
              value={priceDropAlerts}
              onValueChange={setPriceDropAlerts}
              trackColor={{ false: colors.borderColor, true: colors.accentSecondary }}
              thumbColor={priceDropAlerts ? '#ffffff' : colors.card}
              ios_backgroundColor={colors.borderColor}
            />
          </View>

          <View style={styles.row}>
            <Text style={styles.rowLabel}>Email Notifications</Text>
            <Switch
              value={emailNotifications}
              onValueChange={setEmailNotifications}
              trackColor={{ false: colors.borderColor, true: colors.accentSecondary }}
              thumbColor={emailNotifications ? '#ffffff' : colors.card}
              ios_backgroundColor={colors.borderColor}
            />
          </View>

          <View style={styles.row}>
            <Text style={styles.rowLabel}>All Notifications</Text>
            <Switch
              value={notificationsEnabled}
              onValueChange={setNotificationsEnabled}
              trackColor={{ false: colors.borderColor, true: colors.accentSecondary }}
              thumbColor={notificationsEnabled ? '#ffffff' : colors.card}
              ios_backgroundColor={colors.borderColor}
            />
          </View>
        </View>

        <View style={styles.card}>
          <Text style={styles.cardTitle}>Privacy & Security</Text>

          <TouchableOpacity style={styles.listButton} onPress={() => {}}>
            <View style={styles.listLeft}>
              <Feather name="eye" size={20} color={colors.textSecondary} />
              <Text style={styles.listText}>Data & Privacy</Text>
            </View>
            <Feather name="chevron-right" size={20} color={colors.textSecondary} />
          </TouchableOpacity>

          <TouchableOpacity style={styles.listButton} onPress={() => {}}>
            <View style={styles.listLeft}>
              <Feather name="shield" size={20} color={colors.textSecondary} />
              <Text style={styles.listText}>Two-Factor Authentication</Text>
            </View>
            <Feather name="chevron-right" size={20} color={colors.textSecondary} />
          </TouchableOpacity>
        </View>

        <View style={styles.appInfo}>
          <Text style={styles.appInfoText}>PriceFind v1.0.0</Text>
        </View>

        <TouchableOpacity
          style={styles.resetButton}
          onPress={async () => {
            try {
              await AsyncStorage.removeItem('hasSeenOnboarding');
              Alert.alert(
                'Reset Complete',
                'Onboarding state has been reset. The app will now restart.',
                [
                  {
                    text: 'OK',
                    onPress: async () => {
                      await signOut();
                      setTimeout(() => {
                        router.replace('/onboarding');
                      }, 100);
                    },
                  },
                ]
              );
            } catch (error) {
              console.error('Reset error:', error);
              Alert.alert('Error', 'Failed to reset. Please try again.');
            }
          }}
        >
          <Text style={styles.resetText}>Reset Onboarding (Dev)</Text>
        </TouchableOpacity>

        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel="Sign out"
          onPress={handleLogout}
          style={styles.logoutButton}
        >
          <Feather name="log-out" size={18} color={colors.danger} style={styles.inlineIcon} />
          <Text style={styles.logoutText}>Sign Out</Text>
        </TouchableOpacity>

        <View style={{ height: 30 }} />
      </ScrollView>
    </View>
  );
}

const createStyles = (colors: typeof Colors.light) => StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: colors.screenBackground,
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
  container: {
    paddingHorizontal: 16,
    paddingTop: 28,
    paddingBottom: 28,
  },
  heroCard: {
    backgroundColor: colors.cardBackground,
    borderRadius: 28,
    paddingHorizontal: 22,
    paddingVertical: 24,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: colors.cardBorder,
  },
  eyebrow: {
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 1,
    textTransform: 'uppercase',
    color: '#0f766e',
    textAlign: 'center',
    marginBottom: 8,
  },
  headerText: {
    color: colors.textPrimary,
    fontSize: 30,
    fontWeight: '800',
    textAlign: 'center',
    marginBottom: 8,
  },
  heroSubtitle: {
    fontSize: 15,
    lineHeight: 23,
    color: colors.textSecondary,
    textAlign: 'center',
  },
  card: {
    marginBottom: 14,
    backgroundColor: colors.cardBackground,
    padding: 18,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: colors.cardBorder,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.05,
    shadowRadius: 16,
    elevation: 2,
  },
  cardTitle: {
    fontSize: 17,
    fontWeight: '800',
    marginBottom: 12,
    color: colors.text,
  },
  inputGroup: {
    marginBottom: 12,
  },
  label: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.textSecondary,
    marginBottom: 6,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  input: {
    backgroundColor: colors.surface,
    paddingHorizontal: 14,
    paddingVertical: 13,
    borderRadius: 14,
    color: colors.text,
    borderWidth: 1,
    borderColor: colors.borderColor,
  },
  inputDisabled: {
    backgroundColor: colors.surface,
    paddingHorizontal: 14,
    paddingVertical: 13,
    borderRadius: 14,
    color: colors.textMuted,
    borderWidth: 1,
    borderColor: colors.borderColor,
  },
  buttonOutline: {
    marginTop: 6,
    paddingVertical: 13,
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.borderColor,
    borderRadius: 14,
    backgroundColor: colors.surface,
  },
  inlineIcon: {
    marginRight: 8,
  },
  buttonText: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.text,
  },
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 10,
    alignItems: 'center',
  },
  rowLeft: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  rowLabel: {
    fontSize: 14,
    color: colors.text,
    fontWeight: '600',
  },
  helperText: {
    fontSize: 13,
    color: colors.textSecondary,
    fontWeight: '700',
  },
  distanceLabel: {
    marginTop: 14,
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 8,
  },
  prefChip: {
    minHeight: 44,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.borderColor,
    backgroundColor: colors.surface,
    justifyContent: 'center',
    alignItems: 'center',
  },
  distanceChip: {
    minWidth: 92,
  },
  prefChipActive: {
    backgroundColor: colors.textPrimary,
    borderColor: colors.textPrimary,
  },
  prefChipText: {
    color: colors.text,
    fontWeight: '700',
  },
  prefChipTextActive: {
    color: colors.background,
  },
  alertCountText: {
    fontSize: 14,
    color: colors.text,
    fontWeight: '600',
  },
  listButton: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 12,
  },
  listLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  listText: {
    fontSize: 14,
    color: colors.text,
    fontWeight: '600',
  },
  appInfo: {
    alignItems: 'center',
    marginTop: 6,
    marginBottom: 4,
  },
  appInfoText: {
    fontSize: 11,
    color: colors.textMuted,
  },
  resetButton: {
    paddingVertical: 12,
    marginTop: 8,
    borderRadius: 14,
    backgroundColor: colors.surface,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: colors.borderColor,
  },
  resetText: {
    color: colors.textSecondary,
    fontSize: 12,
    fontWeight: '700',
  },
  logoutButton: {
    borderWidth: 1.5,
    borderColor: colors.danger,
    paddingVertical: 14,
    marginTop: 14,
    borderRadius: 14,
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: colors.card,
  },
  logoutText: {
    color: colors.danger,
    fontSize: 15,
    fontWeight: '800',
  },
});

