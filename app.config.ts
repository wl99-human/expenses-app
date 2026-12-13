import type { ConfigContext, ExpoConfig } from 'expo/config';

type ProcessEnvLike = Readonly<Record<string, string | undefined>>;

function getEnv(): ProcessEnvLike {
  const proc = (globalThis as { process?: { env?: ProcessEnvLike } }).process;
  return proc?.env ?? {};
}

export default ({ config }: ConfigContext): ExpoConfig => {
  const env = getEnv();
  const easProjectId = env['EAS_PROJECT_ID']?.trim();
  const googleIosUrlScheme =
    env['GOOGLE_IOS_URL_SCHEME']?.trim() ||
    'com.googleusercontent.apps.placeholder';

  return {
    ...config,
    name: 'Expenses',
    slug: 'expenses-app',
    version: '0.1.0',
    scheme: 'expenses-app',
    platforms: ['ios'],
    orientation: 'portrait',
    userInterfaceStyle: 'automatic',
    ios: {
      bundleIdentifier: 'com.wl99human.expensesapp',
      supportsTablet: false,
      infoPlist: {
        UIBackgroundModes: ['processing'],
        BGTaskSchedulerPermittedIdentifiers: [
          'com.wl99human.expensesapp.gmail-sync',
        ],
        ITSAppUsesNonExemptEncryption: false,
      },
    },
    plugins: [
      ['expo-sqlite', { useSQLCipher: true }],
      'expo-secure-store',
      'expo-background-task',
      [
        '@react-native-google-signin/google-signin',
        { iosUrlScheme: googleIosUrlScheme },
      ],
    ],
    ...(easProjectId ? { extra: { eas: { projectId: easProjectId } } } : {}),
  };
};
