import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import * as Linking from 'expo-linking';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  Alert,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
} from 'react-native';
import { supabase } from '@/lib/supabase';

export default function LoginScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ verification?: string; email?: string }>();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [bannerMessage, setBannerMessage] = useState<string | null>(null);
  const [serverErrorMessage, setServerErrorMessage] = useState('');

  useEffect(() => {
    if (params.email && typeof params.email === 'string') {
      setEmail(params.email);
    }

    if (params.verification === 'sent' && typeof params.email === 'string') {
      setBannerMessage(`Verification email sent to ${params.email}. Please check your inbox and spam folder.`);
    } else {
      setBannerMessage(null);
    }
  }, [params.email, params.verification]);

  const validationMessage = useMemo(() => {
    if (!email.trim() || !password) {
      return 'Please enter your email and password.';
    }
    return '';
  }, [email, password]);

  const errorMessage = serverErrorMessage || validationMessage;
  const isFormValid = !validationMessage;

  const handleLogin = async () => {
    setServerErrorMessage('');

    if (!isFormValid) {
      return;
    }

    setIsLoading(true);
    try {
      const { data, error } = await supabase.auth.signInWithPassword({
        email: email.trim().toLowerCase(),
        password,
      });

      if (error) {
        throw error;
      }

      if (data.user) {
        router.replace('/(tabs)');
      }
    } catch (err: any) {
      const nextMessage = err?.message?.includes('Email not confirmed') || err?.message?.includes('not confirmed')
        ? 'Please check your email and click the verification link before logging in.'
        : err?.message || 'Invalid credentials. Please check your email and password.';
      setServerErrorMessage(nextMessage);
    } finally {
      setIsLoading(false);
    }
  };

  const handleForgotPassword = async () => {
    if (!email.trim()) {
      setServerErrorMessage('Please enter your email address to reset your password.');
      return;
    }

    try {
      const redirectTo = Linking.createURL('/reset-password');
      const { error } = await supabase.auth.resetPasswordForEmail(email.trim().toLowerCase(), {
        redirectTo,
      });
      if (error) throw error;
      Alert.alert(
        'Check your email',
        `Password reset link has been sent to your email.\n\nIf this is your first time testing it, add ${redirectTo} to your Supabase redirect URLs.`
      );
    } catch (err: any) {
      const exactMessage =
        err?.message ||
        err?.error_description ||
        err?.description ||
        JSON.stringify(err, null, 2) ||
        'Failed to send reset email';
      Alert.alert(
        'Error',
        `${exactMessage}\n\nRedirect URL used:\n${Linking.createURL('/reset-password')}\n\nIf needed, add this to the Supabase Auth redirect URLs.`
      );
    }
  };

  return (
    <KeyboardAvoidingView
      style={styles.container}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
    >
      <View style={styles.topGlow} />
      <View style={styles.secondaryGlow} />
      <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
        <View style={styles.content}>
          <View style={styles.heroCard}>
            <Text style={styles.eyebrow}>Welcome back</Text>
            <Text style={styles.title}>Log in to PriceFind</Text>
            <Text style={styles.subtitle}>
              Continue comparing retailer deals, tracking favourites, and planning your shopping lists.
            </Text>
          </View>

          <View style={styles.panel}>
            {bannerMessage ? (
              <View style={styles.banner}>
                <Text style={styles.bannerTitle}>Verify your email</Text>
                <Text style={styles.bannerText}>{bannerMessage}</Text>
              </View>
            ) : null}

            {errorMessage ? (
              <View style={styles.errorContainer}>
                <Text style={styles.errorText}>{errorMessage}</Text>
              </View>
            ) : null}

            <Text style={styles.fieldLabel}>Email address</Text>
            <TextInput
              style={[styles.input, !email.trim() && errorMessage ? styles.inputError : null]}
              placeholder="you@example.com"
              placeholderTextColor="#8a93a2"
              keyboardType="email-address"
              autoCapitalize="none"
              autoCorrect={false}
              value={email}
              onChangeText={(value) => {
                setEmail(value);
                setServerErrorMessage('');
              }}
            />

            <Text style={styles.fieldLabel}>Password</Text>
            <TextInput
              style={[styles.input, !password && errorMessage ? styles.inputError : null]}
              placeholder="Enter your password"
              placeholderTextColor="#8a93a2"
              secureTextEntry
              value={password}
              onChangeText={(value) => {
                setPassword(value);
                setServerErrorMessage('');
              }}
            />

            <TouchableOpacity onPress={handleForgotPassword}>
              <Text style={styles.forgotPassword}>Forgot password?</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.primaryButton, (!isFormValid || isLoading) && styles.buttonDisabled]}
              onPress={handleLogin}
              disabled={!isFormValid || isLoading}
            >
              {isLoading ? (
                <ActivityIndicator color="#fff" />
              ) : (
                <Text style={styles.primaryButtonText}>Log In</Text>
              )}
            </TouchableOpacity>
          </View>

          <View style={styles.footer}>
            <Text style={styles.footerText}>Don't have an account? </Text>
            <TouchableOpacity onPress={() => router.push('/signup')}>
              <Text style={styles.footerLink}>Sign Up</Text>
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
  banner: {
    backgroundColor: '#e7f6f1',
    borderRadius: 16,
    padding: 14,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: '#cfe9e0',
  },
  bannerTitle: {
    fontSize: 14,
    fontWeight: '800',
    color: '#0f766e',
    marginBottom: 4,
  },
  bannerText: {
    fontSize: 13,
    lineHeight: 20,
    color: '#25655c',
  },
  errorContainer: {
    backgroundColor: '#fff1ef',
    borderRadius: 14,
    padding: 12,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: '#f6c5bf',
  },
  errorText: {
    color: '#b42318',
    fontSize: 14,
    fontWeight: '700',
  },
  fieldLabel: {
    fontSize: 14,
    fontWeight: '700',
    color: '#111',
    marginBottom: 8,
  },
  input: {
    minHeight: 52,
    backgroundColor: '#f8fafc',
    borderRadius: 14,
    paddingHorizontal: 16,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: '#d9dfeb',
    fontSize: 16,
    color: '#111',
  },
  inputError: {
    borderColor: '#e11d48',
  },
  forgotPassword: {
    color: '#0f766e',
    fontWeight: '700',
    marginBottom: 22,
    textAlign: 'right',
  },
  primaryButton: {
    minHeight: 54,
    backgroundColor: '#111',
    borderRadius: 14,
    justifyContent: 'center',
    alignItems: 'center',
    shadowColor: '#111',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.16,
    shadowRadius: 18,
    elevation: 4,
  },
  buttonDisabled: {
    opacity: 0.45,
  },
  primaryButtonText: {
    color: '#fff',
    fontWeight: '800',
    fontSize: 16,
  },
  footer: {
    flexDirection: 'row',
    justifyContent: 'center',
    marginTop: 18,
  },
  footerText: {
    color: '#6b7280',
    fontSize: 14,
  },
  footerLink: {
    color: '#111',
    fontWeight: '700',
    fontSize: 14,
  },
});
