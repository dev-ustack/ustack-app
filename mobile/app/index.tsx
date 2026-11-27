import { useEffect } from 'react';
import { View, Image } from 'react-native';
import { Redirect } from 'expo-router';
import { useAuth } from '@/lib/auth-context';
import { Colors } from '@/constants/colors';

export default function Index() {
  const { isAuthenticated, isLoading } = useAuth();

  if (isLoading) {
    return (
      <View style={{ flex: 1, backgroundColor: Colors.background, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 24 }}>
        <Image
          source={require('../assets/ustack-logo-animation.gif')}
          style={{ width: '100%', maxWidth: 360, aspectRatio: 16 / 9, borderRadius: 24 }}
          resizeMode="contain"
          accessible
          accessibilityLabel="UStack logo animation"
        />
      </View>
    );
  }

  return <Redirect href={isAuthenticated ? '/(tabs)' : '/(auth)'} />;
}
