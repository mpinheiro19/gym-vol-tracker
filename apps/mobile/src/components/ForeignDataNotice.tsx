import { router } from 'expo-router';
import { Button, Text, View } from 'react-native';

import { FOREIGN_DATA_TEXT } from '../sync/summary';
import { formStyles } from './SetFields';

/** In place of the set forms when the device holds another user's sets (D7). */
export function ForeignDataNotice() {
  return (
    <View style={formStyles.center}>
      <Text style={formStyles.error}>{FOREIGN_DATA_TEXT}</Text>
      <Button
        title="Voltar"
        onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))}
      />
    </View>
  );
}
