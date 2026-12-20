import { StyleSheet, Text, View } from 'react-native';

export function MissingApiUrl() {
  return (
    <View style={styles.container}>
      <Text style={styles.error}>
        EXPO_PUBLIC_API_URL não configurada. Copie apps/mobile/.env.example para apps/mobile/.env.
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  error: { fontSize: 16, color: '#b00020', textAlign: 'center' },
});
