import { StatusBar } from 'expo-status-bar';
import { StyleSheet, Text, View } from 'react-native';

/** Root M0 bootstrap shell rendered by the Expo dev-build entrypoint. */
export function App() {
  return (
    <View style={styles.container} testID="app-bootstrap-root">
      <StatusBar style="auto" />
      <Text style={styles.title}>Expenses</Text>
      <Text style={styles.subtitle}>
        On-device only — PayLah! receipts stay encrypted on this device.
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 24,
    backgroundColor: '#FFFFFF',
  },
  title: {
    fontSize: 28,
    fontWeight: '700',
    color: '#111827',
    marginBottom: 8,
  },
  subtitle: {
    fontSize: 15,
    color: '#4B5563',
    textAlign: 'center',
  },
});
