import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { TEST_IDS } from '../testIds';
import { colors, radius, spacing, typography } from '../theme';

export interface OnboardingScreenProps {
  readonly isConnecting: boolean;
  readonly errorMessage: string | null;
  readonly onConnect: () => void;
}

const PRIVACY_DISCLOSURES = [
  'Read-only Gmail access (gmail.readonly): fetches only DBS PayLah! receipt emails and never modifies your inbox.',
  'SQLCipher encrypted on-device storage: receipts, notes, and category rules stay encrypted locally.',
  'Zero external servers or analytics: no backend proxy, no telemetry, and no third-party tracking.',
  'Google OAuth Testing mode (<= 100 test users): personal-use access without third-party cloud sharing.',
] as const;

/** First-run onboarding screen explaining on-device privacy guarantees and initiating Gmail OAuth. */
export function OnboardingScreen({
  isConnecting,
  errorMessage,
  onConnect,
}: OnboardingScreenProps) {
  return (
    <View style={styles.screen} testID={TEST_IDS.onboarding.screen}>
      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.header}>
          <Text style={styles.title}>PayLah! Expense Tracker</Text>
          <Text style={styles.subtitle}>
            Track your DBS PayLah! receipts privately on your device.
          </Text>
        </View>

        <View style={styles.card} testID={TEST_IDS.onboarding.explainerCard}>
          <Text style={styles.cardHeading}>On-Device Privacy Guarantee</Text>
          {PRIVACY_DISCLOSURES.map((item) => (
            <View key={item} style={styles.bulletRow}>
              <Text style={styles.bulletDot}>•</Text>
              <Text style={styles.bulletText}>{item}</Text>
            </View>
          ))}
        </View>

        {errorMessage !== null ? (
          <View
            style={styles.errorBanner}
            testID={TEST_IDS.onboarding.errorBanner}
          >
            <Text style={styles.errorText}>{errorMessage}</Text>
            <Pressable
              style={styles.retryButton}
              testID={TEST_IDS.onboarding.retryButton}
              onPress={onConnect}
              disabled={isConnecting}
              accessibilityRole="button"
            >
              <Text style={styles.retryText}>Retry</Text>
            </Pressable>
          </View>
        ) : null}

        <Pressable
          style={[
            styles.connectButton,
            isConnecting && styles.connectButtonDisabled,
          ]}
          testID={TEST_IDS.onboarding.connectButton}
          onPress={onConnect}
          disabled={isConnecting}
          accessibilityRole="button"
        >
          {isConnecting ? (
            <ActivityIndicator
              testID={TEST_IDS.onboarding.loadingIndicator}
              color={colors.surface}
              size="small"
            />
          ) : null}
          <Text style={styles.connectText}>Connect Gmail</Text>
        </Pressable>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: colors.canvas,
  },
  content: {
    flexGrow: 1,
    justifyContent: 'center',
    padding: spacing.xl,
    gap: spacing.lg,
  },
  header: {
    gap: spacing.sm,
  },
  title: {
    ...typography.title,
  },
  subtitle: {
    ...typography.body,
    color: colors.textSecondary,
  },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
    gap: spacing.md,
  },
  cardHeading: {
    ...typography.subheading,
  },
  bulletRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm,
  },
  bulletDot: {
    ...typography.bodyStrong,
    color: colors.accent,
  },
  bulletText: {
    ...typography.body,
    color: colors.textSecondary,
    flex: 1,
  },
  errorBanner: {
    backgroundColor: colors.dangerSoft,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.danger,
    padding: spacing.md,
    gap: spacing.sm,
  },
  errorText: {
    ...typography.body,
    color: colors.danger,
  },
  retryButton: {
    alignSelf: 'flex-start',
    backgroundColor: colors.surface,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.danger,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
  },
  retryText: {
    ...typography.bodyStrong,
    color: colors.danger,
  },
  connectButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    backgroundColor: colors.accent,
    borderRadius: radius.md,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.lg,
  },
  connectButtonDisabled: {
    opacity: 0.7,
  },
  connectText: {
    ...typography.subheading,
    color: colors.surface,
  },
});
