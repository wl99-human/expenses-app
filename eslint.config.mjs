import { defineConfig } from 'eslint/config';
import expoConfig from 'eslint-config-expo/flat.js';
import globals from 'globals';

export default defineConfig([
  {
    ignores: ['coverage/**', 'dist/**', '.expo/**', 'node_modules/**'],
  },
  ...expoConfig,
  {
    rules: {
      // TypeScript (`tsc --noEmit`) enforces authoritative module resolution across TS and Node ESM.
      'import/no-unresolved': 'off',
    },
  },
  {
    files: ['*.config.js', '*.config.mjs', 'scripts/**/*.mjs', '*.mjs'],
    languageOptions: {
      globals: {
        ...globals.node,
      },
    },
  },
  {
    files: ['src/domain/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: 'react',
              message: 'src/domain/** must stay pure TypeScript with zero React imports.',
            },
            {
              name: 'react-native',
              message: 'src/domain/** must stay pure TypeScript with zero React Native imports.',
            },
            {
              name: 'expo',
              message: 'src/domain/** must stay pure TypeScript with zero Expo imports.',
            },
          ],
          patterns: [
            {
              group: [
                'expo-*',
                'expo/*',
                'drizzle-orm',
                'drizzle-orm/*',
                '@react-native-google-signin/*',
                '../ingestion',
                '../ingestion/**',
                '**/ingestion',
                '**/ingestion/**',
                '../persistence',
                '../persistence/**',
                '**/persistence',
                '**/persistence/**',
                '../ui',
                '../ui/**',
                '**/ui',
                '**/ui/**',
              ],
              message:
                'src/domain/** cannot import React Native, Expo, SQLite/Drizzle, or other src/ layers.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['src/ingestion/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: 'react',
              message: 'src/ingestion/** cannot depend on React.',
            },
            {
              name: 'react-native',
              message: 'src/ingestion/** cannot depend on React Native.',
            },
          ],
          patterns: [
            {
              group: ['../ui', '../ui/**', '**/ui', '**/ui/**'],
              message: 'src/ingestion/** cannot import from src/ui/**.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['src/persistence/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: 'react',
              message: 'src/persistence/** cannot depend on React.',
            },
            {
              name: 'react-native',
              message: 'src/persistence/** cannot depend on React Native.',
            },
          ],
          patterns: [
            {
              group: [
                '../ui',
                '../ui/**',
                '**/ui',
                '**/ui/**',
                '../ingestion',
                '../ingestion/**',
                '**/ingestion',
                '**/ingestion/**',
              ],
              message: 'src/persistence/** cannot import from src/ui/** or src/ingestion/**.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['src/ui/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: 'expo-sqlite',
              message: 'src/ui/** must access storage via src/persistence/** repositories, never expo-sqlite directly.',
            },
            {
              name: 'expo-secure-store',
              message: 'src/ui/** must access Keychain via src/persistence/**, never expo-secure-store directly.',
            },
          ],
          patterns: [
            {
              group: ['drizzle-orm', 'drizzle-orm/**'],
              message: 'src/ui/** must access storage via src/persistence/** repositories, never drizzle-orm directly.',
            },
          ],
        },
      ],
    },
  },
]);
