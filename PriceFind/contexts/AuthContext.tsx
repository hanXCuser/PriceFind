import { createContext, useContext, useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { Session, User } from '@supabase/supabase-js';
import * as Linking from 'expo-linking';

interface AuthContextType {
  session: Session | null;
  user: User | null;
  isLoading: boolean;
  isRecoveryMode: boolean;
  clearRecoveryMode: () => void;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType>({
  session: null,
  user: null,
  isLoading: true,
  isRecoveryMode: false,
  clearRecoveryMode: () => {},
  signOut: async () => {},
});

function extractAuthParams(url: string) {
  const [base, hash = ''] = url.split('#');
  const queryString = base.includes('?') ? base.slice(base.indexOf('?') + 1) : '';
  const queryParams = new URLSearchParams(queryString);
  const hashParams = new URLSearchParams(hash);

  const getParam = (key: string) => hashParams.get(key) || queryParams.get(key);

  return {
    accessToken: getParam('access_token'),
    refreshToken: getParam('refresh_token'),
    type: getParam('type'),
  };
}

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isRecoveryMode, setIsRecoveryMode] = useState(false);

  useEffect(() => {
    const handleIncomingUrl = async (url: string | null) => {
      if (!url) return;

      const { accessToken, refreshToken, type } = extractAuthParams(url);
      if (type === 'recovery') {
        setIsRecoveryMode(true);
      }

      if (!accessToken || !refreshToken) {
        return;
      }

      const { data, error } = await supabase.auth.setSession({
        access_token: accessToken,
        refresh_token: refreshToken,
      });

      if (error) {
        console.error('AuthContext: Failed to restore recovery session:', error);
        return;
      }

      setSession(data.session);
      setUser(data.session?.user ?? null);
    };

    // Get initial session
    supabase.auth.getSession().then(({ data: { session } }) => {
      setSession(session);
      setUser(session?.user ?? null);
      setIsLoading(false);
    });

    Linking.getInitialURL()
      .then(handleIncomingUrl)
      .catch((error) => console.error('AuthContext: Failed to read initial URL:', error));

    // Listen for auth changes
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'PASSWORD_RECOVERY') {
        setIsRecoveryMode(true);
      }
      setSession(session);
      setUser(session?.user ?? null);
      setIsLoading(false);
    });

    const linkingSubscription = Linking.addEventListener('url', ({ url }) => {
      handleIncomingUrl(url).catch((error) => {
        console.error('AuthContext: Failed to handle incoming URL:', error);
      });
    });

    return () => {
      subscription.unsubscribe();
      linkingSubscription.remove();
    };
  }, []);

  const signOut = async () => {
    try {
      console.log('AuthContext: Signing out user');
      const { error } = await supabase.auth.signOut();
      if (error) {
        console.error('AuthContext: Sign out error:', error);
        throw error;
      }
      console.log('AuthContext: Sign out successful');
      setSession(null);
      setUser(null);
      setIsRecoveryMode(false);
    } catch (error) {
      console.error('AuthContext: Sign out failed:', error);
      throw error;
    }
  };

  return (
    <AuthContext.Provider
      value={{
        session,
        user,
        isLoading,
        isRecoveryMode,
        clearRecoveryMode: () => setIsRecoveryMode(false),
        signOut,
      }}>
      {children}
    </AuthContext.Provider>
  );
}
