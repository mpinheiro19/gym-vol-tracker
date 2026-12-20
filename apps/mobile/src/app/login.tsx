import { StyleSheet, View } from 'react-native';

import { HealthStatus } from '../components/HealthStatus';
import { MissingApiUrl } from '../components/MissingApiUrl';
import { API_URL } from '../config';

export default function LoginScreen() {
  if (!API_URL) {
    return <MissingApiUrl />;
  }
  return (
    <View style={styles.container}>
      <HealthStatus apiUrl={API_URL} />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, justifyContent: 'center', padding: 24, gap: 16, backgroundColor: '#fff' },
});
