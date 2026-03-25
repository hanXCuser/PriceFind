import { useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/contexts/AuthContext';

export default function ResetPasswordScreen() {
  const router = useRouter();
  const { isRecoveryMode, clearRecoveryMode } = useAuth();
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [serverErrorMessage, setServerErrorMessage] = useState('');

  const validationMessage = useMemo(() => {
    if (!password || !confirmPassword) {
      return 'Please enter and confirm your new password.';
    }

    if (password.length < 6) {
      return 'Password must be at least 6 characters.';
    }

    if (password !== confirmPassword) {
      return 'Passwords do not match.';
    }

    return '';
  }, [confirmPassword, password]);

  const errorMessage = serverErrorMessage || validationMessage;
  const isFormValid = !validationMessage;

  const handleSavePassword = async () => {
    setServerErrorMessage('');

    if (!isFormValid) {
      return;
    }

    setIsSaving(true);
    try {
      const { error } = await supabase.auth.updateUser({ password });
      if (error) {
        throw error;
      }

      clearRecoveryMode();
      Alert.alert('Password updated', 'Your password has been reset successfully.', [
        {
          text: 'OK',
          onPress: () => router.replace('/login'),
        },
      ]);
    } catch (err: any) {
      setServerErrorMessage(err?.message || 'Failed to update password.');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <KeyboardAvoidingView
      style={styles.container}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
      <View style={styles.topGlow} />
      <View style={styles.secondaryGlow} />
      <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
        <View style={styles.content}>
          <View style={styles.heroCard}>
            <Text style={styles.eyebrow}>Password recovery</Text>
            <Text style={styles.title}>Create a new password</Text>
            <Text style={styles.subtitle}>
              Choose a new password for your PriceFind account and continue your demo smoothly.
            </Text>
          </View>

          <View style={styles.panel}>
            {!isRecoveryMode ? (
              <View style={styles.infoBanner}>
                <Text style={styles.infoBannerTitle}>Recovery link needed</Text>
                <Text style={styles.infoBannerText}>
                  Open the password reset link from your email on this device to continue.
                </Text>
              </View>
            ) : null}

            {errorMessage ? (
              <View style={styles.errorContainer}>
                <Text style={styles.errorText}>{errorMessage}</Text>
              </View>
            ) : null}

            <Text style={styles.fieldLabel}>New password</Text>
            <TextInput
              style={[styles.input, !password && errorMessage ? styles.inputError : null]}
              placeholder="Enter a new password"
              placeholderTextColor="#8a93a2"
              secureTextEntry
              value={password}
              onChangeText={(value) => {
                setPassword(value);
                setServerErrorMessage('');
              }}
            />

            <Text style={styles.fieldLabel}>Confirm password</Text>
            <TextInput
              style={[styles.input, !confirmPassword && errorMessage ? styles.inputError : null]}
              placeholder="Confirm your new password"
              placeholderTextColor="#8a93a2"
              secureTextEntry
              value={confirmPassword}
              onChangeText={(value) => {
                setConfirmPassword(value);
                setServerErrorMessage('');
              }}
            />

            <TouchableOpacity
              style={[styles.primaryButton, (!isFormValid || isSaving || !isRecoveryMode) && styles.buttonDisabled]}
              onPress={handleSavePassword}
              disabled={!isFormValid || isSaving || !isRecoveryMode}>
              {isSaving ? (
                <ActivityIndicator color="#fff" />
              ) : (
                <Text style={styles.primaryButtonText}>Update Password</Text>
              )}
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.secondaryButton}
              onPress={() => {
                clearRecoveryMode();
                router.replace('/login');
              }}>
              <Text style={styles.secondaryButtonText}>Back to login</Text>
            </TouchableOpacity>
          </View>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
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
  content: {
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
  infoBanner: {
    backgroundColor: '#eef6ff',
    borderRadius: 18,
    padding: 14,
    marginBottom: 14,
    borderWidth: 1,
    borderColor: '#c9def8',
  },
  infoBannerTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: '#2563eb',
    marginBottom: 4,
  },
  infoBannerText: {
    fontSize: 13,
    lineHeight: 19,
    color: '#4b5563',
  },
  errorContainer: {
    backgroundColor: '#fff1f2',
    borderWidth: 1,
    borderColor: '#fecdd3',
    borderRadius: 18,
    paddingHorizontal: 14,
    paddingVertical: 12,
    marginBottom: 14,
  },
  errorText: {
    color: '#be123c',
    fontSize: 13,
    lineHeight: 18,
    textAlign: 'center',
  },
  fieldLabel: {
    fontSize: 13,
    fontWeight: '700',
    color: '#111827',
    marginBottom: 8,
    marginTop: 8,
  },
  input: {
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#ddd6ce',
    borderRadius: 18,
    paddingHorizontal: 16,
    paddingVertical: 14,
    fontSize: 15,
    color: '#111',
  },
  inputError: {
    borderColor: '#fda4af',
  },
  primaryButton: {
    backgroundColor: '#0f766e',
    borderRadius: 18,
    paddingVertical: 15,
    alignItems: 'center',
    marginTop: 20,
  },
  primaryButtonText: {
    color: '#fff',
    fontSize: 15,
    fontWeight: '700',
  },
  secondaryButton: {
    alignItems: 'center',
    marginTop: 14,
    paddingVertical: 10,
  },
  secondaryButtonText: {
    color: '#0f766e',
    fontSize: 14,
    fontWeight: '700',
  },
  buttonDisabled: {
    opacity: 0.55,
  },
});
