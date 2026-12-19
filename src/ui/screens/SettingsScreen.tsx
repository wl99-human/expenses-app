import { useState } from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import type { SyncStatusSummary } from '../../ingestion';
import { formatSgtDateTime } from '../formatters';
import { TEST_IDS } from '../testIds';
import { badges, colors, radius, spacing, typography } from '../theme';

export interface SettingsScreenProps {
  readonly accountEmail: string | null;
  readonly syncStatus: SyncStatusSummary;
  readonly isBusy: boolean;
  readonly errorMessage: string | null;
  readonly onBack: () => void;
  readonly onSyncNow: () => void;
  readonly onReauthenticate: () => void;
  readonly onDisconnectAndWipe: () => void;
}

interface StatusBadgeStyle {
  readonly label: string;
  readonly backgroundColor: string;
  readonly textColor: string;
}

function getSyncBadgeStyle(syncStatus: SyncStatusSummary): StatusBadgeStyle {
  switch (syncStatus.status) {
    case 'idle':
      return {
        label:
          syncStatus.hasCheckpoint || syncStatus.lastSuccessAt !== null
            ? 'Up to date'
            : 'Ready',
        backgroundColor: badges.nonSpend.backgroundColor,
        textColor: badges.nonSpend.textColor,
      };
    case 'syncing':
      return {
        label: 'Syncing',
        backgroundColor: badges.spend.backgroundColor,
        textColor: badges.spend.textColor,
      };
    case 'auth_required':
      return {
        label: 'Reconnect Required',
        backgroundColor: badges.warning.backgroundColor,
        textColor: badges.warning.textColor,
      };
    case 'error':
      return {
        label: 'Sync Error',
        backgroundColor: badges.error.backgroundColor,
        textColor: badges.error.textColor,
      };
  }
}

function getBackgroundStatusCopy(
  availability: SyncStatusSummary['backgroundAvailability'],
): string {
  switch (availability) {
    case 'available':
      return 'Background refresh: Available — iOS BGTaskScheduler runs periodically (>= 15 min minimum interval).';
    case 'restricted':
      return 'Background refresh: Restricted in iOS Settings — iOS BGTaskScheduler requires >= 15 min minimum interval when enabled.';
    case 'unknown':
      return 'Background refresh: Status pending — iOS BGTaskScheduler runs periodically (>= 15 min minimum interval).';
  }
}

export function SettingsScreen({
  accountEmail,
  syncStatus,
  isBusy,
  errorMessage,
  onBack,
  onSyncNow,
  onReauthenticate,
  onDisconnectAndWipe,
}: SettingsScreenProps) {
  const [confirmModalOpen, setConfirmModalOpen] = useState<boolean>(false);

  const badgeStyle = getSyncBadgeStyle(syncStatus);
  const syncNowDisabled = isBusy || !syncStatus.canRetry;

  function handleConfirmWipe(): void {
    setConfirmModalOpen(false);
    onDisconnectAndWipe();
  }

  return (
    <View style={styles.container} testID={TEST_IDS.settings.screen}>
      <View style={styles.header}>
        <Pressable
          accessibilityRole="button"
          onPress={onBack}
          style={styles.backButton}
          testID={TEST_IDS.settings.backButton}
        >
          <Text style={styles.backButtonText}>Back</Text>
        </Pressable>
        <Text style={styles.headerTitle}>Settings</Text>
        <View style={styles.headerSpacer} />
      </View>

      <ScrollView contentContainerStyle={styles.scrollContent}>
        {errorMessage !== null ? (
          <View
            style={styles.errorBanner}
            testID={TEST_IDS.settings.errorBanner}
          >
            <Text style={styles.errorBannerText}>{errorMessage}</Text>
          </View>
        ) : null}

        <View style={styles.card}>
          <Text style={styles.cardTitle}>Connected Gmail Account</Text>
          <Text
            style={styles.accountEmail}
            testID={TEST_IDS.settings.accountEmailText}
          >
            {accountEmail ?? 'Not connected'}
          </Text>
          <Text style={styles.caption}>
            Read-only gmail.readonly access. Receipts are parsed strictly on
            device.
          </Text>
        </View>

        <View style={styles.card}>
          <View style={styles.cardHeaderRow}>
            <Text style={styles.cardTitle}>Sync Health</Text>
            <View
              style={[
                styles.statusBadge,
                { backgroundColor: badgeStyle.backgroundColor },
              ]}
              testID={TEST_IDS.settings.syncStatusBadge}
            >
              <Text
                style={[styles.statusBadgeText, { color: badgeStyle.textColor }]}
              >
                {badgeStyle.label}
              </Text>
            </View>
          </View>

          <Text
            style={styles.statusMessage}
            testID={TEST_IDS.settings.syncStatusMessage}
          >
            {syncStatus.userMessage}
          </Text>

          <Text
            style={styles.metaText}
            testID={TEST_IDS.settings.lastSyncText}
          >
            {`Last successful sync: ${formatSgtDateTime(syncStatus.lastSuccessAt)}`}
          </Text>

          <Text style={styles.metaText} testID={TEST_IDS.settings.bgStatusText}>
            {getBackgroundStatusCopy(syncStatus.backgroundAvailability)}
          </Text>

          <View style={styles.actionsStack}>
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ disabled: syncNowDisabled }}
              disabled={syncNowDisabled}
              onPress={onSyncNow}
              style={[
                styles.primaryButton,
                syncNowDisabled ? styles.buttonDisabled : null,
              ]}
              testID={TEST_IDS.settings.syncNowButton}
            >
              <Text style={styles.primaryButtonText}>Sync Now</Text>
            </Pressable>

            <Pressable
              accessibilityRole="button"
              accessibilityState={{ disabled: isBusy }}
              disabled={isBusy}
              onPress={onReauthenticate}
              style={[
                syncStatus.needsReconnect
                  ? styles.reconnectEmphasisButton
                  : styles.secondaryButton,
                isBusy ? styles.buttonDisabled : null,
              ]}
              testID={TEST_IDS.settings.reauthButton}
            >
              <Text
                style={
                  syncStatus.needsReconnect
                    ? styles.reconnectEmphasisButtonText
                    : styles.secondaryButtonText
                }
              >
                Re-authenticate Gmail
              </Text>
            </Pressable>
          </View>
        </View>

        <View style={styles.dangerCard}>
          <Text style={styles.cardTitle}>Data & Privacy</Text>
          <Text style={styles.caption}>
            Disconnect Gmail and erase the local encrypted SQLCipher database
            and Keychain credentials from this device.
          </Text>

          <Pressable
            accessibilityRole="button"
            accessibilityState={{ disabled: isBusy }}
            disabled={isBusy}
            onPress={() => setConfirmModalOpen(true)}
            style={[
              styles.wipeButton,
              isBusy ? styles.buttonDisabled : null,
            ]}
            testID={TEST_IDS.settings.wipeButton}
          >
            <Text style={styles.wipeButtonText}>Disconnect & Wipe</Text>
          </Pressable>
        </View>
      </ScrollView>

      <Modal
        animationType="fade"
        onRequestClose={() => setConfirmModalOpen(false)}
        transparent
        visible={confirmModalOpen}
        testID={TEST_IDS.settings.wipeModal}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>Disconnect & Wipe Local Data?</Text>
            <Text style={styles.modalBody}>
              This will permanently erase your local encrypted transactions,
              notes, and category rules from this device. Your Gmail emails
              remain untouched.
            </Text>

            <View style={styles.modalActions}>
              <Pressable
                accessibilityRole="button"
                onPress={() => setConfirmModalOpen(false)}
                style={styles.modalCancelButton}
                testID={TEST_IDS.settings.wipeCancelButton}
              >
                <Text style={styles.modalCancelText}>Cancel</Text>
              </Pressable>

              <Pressable
                accessibilityRole="button"
                accessibilityState={{ disabled: isBusy }}
                disabled={isBusy}
                onPress={handleConfirmWipe}
                style={[
                  styles.modalConfirmButton,
                  isBusy ? styles.buttonDisabled : null,
                ]}
                testID={TEST_IDS.settings.wipeConfirmButton}
              >
                <Text style={styles.modalConfirmText}>Confirm Wipe</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.canvas,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    backgroundColor: colors.surface,
  },
  backButton: {
    paddingVertical: spacing.xs,
    paddingHorizontal: spacing.sm,
  },
  backButtonText: {
    ...typography.bodyStrong,
    color: colors.accent,
  },
  headerTitle: {
    ...typography.heading,
  },
  headerSpacer: {
    width: 48,
  },
  scrollContent: {
    padding: spacing.lg,
    gap: spacing.lg,
  },
  errorBanner: {
    backgroundColor: badges.error.backgroundColor,
    borderRadius: radius.sm,
    padding: spacing.md,
  },
  errorBannerText: {
    ...typography.caption,
    color: badges.error.textColor,
    fontWeight: '600',
  },
  card: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.lg,
    padding: spacing.lg,
    gap: spacing.sm,
  },
  dangerCard: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: badges.error.backgroundColor,
    borderRadius: radius.lg,
    padding: spacing.lg,
    gap: spacing.md,
  },
  cardHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  cardTitle: {
    ...typography.subheading,
  },
  accountEmail: {
    ...typography.bodyStrong,
  },
  caption: {
    ...typography.caption,
  },
  statusBadge: {
    borderRadius: radius.pill,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
  },
  statusBadgeText: {
    fontSize: 12,
    fontWeight: '700',
  },
  statusMessage: {
    ...typography.body,
  },
  metaText: {
    ...typography.caption,
    color: colors.textSecondary,
  },
  actionsStack: {
    gap: spacing.sm,
    marginTop: spacing.xs,
  },
  primaryButton: {
    backgroundColor: colors.accent,
    borderRadius: radius.md,
    paddingVertical: spacing.md,
    alignItems: 'center',
  },
  primaryButtonText: {
    ...typography.bodyStrong,
    color: colors.surface,
  },
  secondaryButton: {
    backgroundColor: colors.surfaceMuted,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingVertical: spacing.md,
    alignItems: 'center',
  },
  secondaryButtonText: {
    ...typography.bodyStrong,
    color: colors.textPrimary,
  },
  reconnectEmphasisButton: {
    backgroundColor: colors.warning,
    borderRadius: radius.md,
    paddingVertical: spacing.md,
    alignItems: 'center',
  },
  reconnectEmphasisButtonText: {
    ...typography.bodyStrong,
    color: colors.surface,
  },
  wipeButton: {
    backgroundColor: badges.error.backgroundColor,
    borderRadius: radius.md,
    paddingVertical: spacing.md,
    alignItems: 'center',
  },
  wipeButtonText: {
    ...typography.bodyStrong,
    color: badges.error.textColor,
  },
  buttonDisabled: {
    opacity: 0.5,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.5)',
    justifyContent: 'center',
    padding: spacing.xl,
  },
  modalCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: spacing.xl,
    gap: spacing.md,
  },
  modalTitle: {
    ...typography.heading,
  },
  modalBody: {
    ...typography.body,
    color: colors.textSecondary,
  },
  modalActions: {
    flexDirection: 'row',
    gap: spacing.md,
    marginTop: spacing.sm,
  },
  modalCancelButton: {
    flex: 1,
    backgroundColor: colors.surfaceMuted,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingVertical: spacing.md,
    alignItems: 'center',
  },
  modalCancelText: {
    ...typography.bodyStrong,
    color: colors.textPrimary,
  },
  modalConfirmButton: {
    flex: 1,
    backgroundColor: colors.danger,
    borderRadius: radius.md,
    paddingVertical: spacing.md,
    alignItems: 'center',
  },
  modalConfirmText: {
    ...typography.bodyStrong,
    color: colors.surface,
  },
});
