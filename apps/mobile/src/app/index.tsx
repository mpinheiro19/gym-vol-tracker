import { Button, StyleSheet, View } from 'react-native';

import { useSession } from '../session/SessionProvider';

// Interim: replaced by the profile screen in the next step.
export default function ProfileScreen() {
  const { signOut } = useSession();
  return (
    <View style={styles.container}>
      <Button title="Sair" onPress={signOut} />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, justifyContent: 'center', padding: 24 },
});
