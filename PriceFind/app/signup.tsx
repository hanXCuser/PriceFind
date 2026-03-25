import { useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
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

export default function SignupScreen() {
  const router = useRouter();
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [email, setEmail] = useState('');
  const [address, setAddress] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [serverErrorMessage, setServerErrorMessage] = useState('');

  const validationMessage = useMemo(() => {
    if (!firstName.trim() || !lastName.trim() || !email.trim() || !address.trim() || !password || !confirmPassword) {
      return 'Please fill in all fields.';
    }
    if (password.length < 6) {
      return 'Password must be at least 6 characters long.';
    }
    if (password !== confirmPassword) {
      return 'Passwords do not match.';
    }
    return '';
  }, [address, confirmPassword, email, firstName, lastName, password]);

  const errorMessage = serverErrorMessage || validationMessage;
  const isFormValid = !validationMessage;

  const handleSignup = async () => {
    setServerErrorMessage('');

    if (!isFormValid) {
      return;
    }

    setIsLoading(true);

    try {
      const normalizedEmail = email.trim().toLowerCase();
      const { data, error } = await supabase.auth.signUp({
        email: normalizedEmail,
        password,
        options: {
          data: {
            first_name: firstName.trim(),
            last_name: lastName.trim(),
            address: address.trim(),
          },
        },
      });

      if (error) {
        throw error;
      }

      setIsLoading(false);

      if (data.user && !data.session) {
        router.replace({ pathname: '/login', params: { verification: 'sent', email: normalizedEmail } });
        return;
      }

      if (data.session) {
        router.replace('/(tabs)');
        setTimeout(() => {
          Alert.alert('Account created!', 'Welcome to PriceFind!');
        }, 500);
        return;
      }

      router.replace('/login');
      setTimeout(() => {
        Alert.alert('Account created!', 'You can now log in.');
      }, 500);
    } catch (err: any) {
      const exactMessage =
        err?.message ||
        err?.error_description ||
        err?.description ||
        JSON.stringify(err, null, 2) ||
        'Unable to create account';
      setServerErrorMessage(exactMessage);
      setIsLoading(false);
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
            <Text style={styles.eyebrow}>Get started</Text>
            <Text style={styles.title}>Create your PriceFind account</Text>
            <Text style={styles.subtitle}>
              Save favourites, compare retailer deals, and build shopping lists that stay easy to manage.
            </Text>
          </View>

          <View style={styles.panel}>
            {errorMessage ? (
              <View style={styles.errorContainer}>
                <Text style={styles.errorText}>{errorMessage}</Text>
              </View>
            ) : null}

            <Text style={styles.fieldLabel}>First name</Text>
            <TextInput
              style={[styles.input, !firstName.trim() && errorMessage ? styles.inputError : null]}
              placeholder="Enter your first name"
              placeholderTextColor="#8a93a2"
              value={firstName}
              onChangeText={(value) => {
                setFirstName(value);
                setServerErrorMessage('');
              }}
            />

            <Text style={styles.fieldLabel}>Last name</Text>
            <TextInput
              style={[styles.input, !lastName.trim() && errorMessage ? styles.inputError : null]}
              placeholder="Enter your last name"
              placeholderTextColor="#8a93a2"
              value={lastName}
              onChangeText={(value) => {
                setLastName(value);
                setServerErrorMessage('');
              }}
            />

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

            <Text style={styles.fieldLabel}>Address</Text>
            <TextInput
              style={[styles.input, !address.trim() && errorMessage ? styles.inputError : null]}
              placeholder="Where do you shop from?"
              placeholderTextColor="#8a93a2"
              value={address}
              onChangeText={(value) => {
                setAddress(value);
                setServerErrorMessage('');
              }}
            />

            <Text style={styles.fieldLabel}>Password</Text>
            <TextInput
              style={[styles.input, ((password.length > 0 && password.length < 6) || (confirmPassword.length > 0 && password !== confirmPassword)) && errorMessage ? styles.inputError : null]}
              placeholder="Create a password"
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
              style={[styles.input, (confirmPassword.length > 0 && password !== confirmPassword) && errorMessage ? styles.inputError : null]}
              placeholder="Re-enter your password"
              placeholderTextColor="#8a93a2"
              secureTextEntry
              value={confirmPassword}
              onChangeText={(value) => {
                setConfirmPassword(value);
                setServerErrorMessage('');
              }}
            />

            <TouchableOpacity
              style={[styles.primaryButton, (!isFormValid || isLoading) && styles.buttonDisabled]}
              onPress={handleSignup}
              disabled={!isFormValid || isLoading}
            >
              {isLoading ? (
                <ActivityIndicator color="#fff" />
              ) : (
                <Text style={styles.primaryButtonText}>Sign Up</Text>
              )}
            </TouchableOpacity>
          </View>

          <View style={styles.footer}>
            <Text style={styles.footerText}>Already have an account? </Text>
            <TouchableOpacity onPress={() => router.push('/login')}>
              <Text style={styles.footerLink}>Log In</Text>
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
  primaryButton: {
    minHeight: 54,
    backgroundColor: '#111',
    borderRadius: 14,
    justifyContent: 'center',
    alignItems: 'center',
    marginTop: 6,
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
});
