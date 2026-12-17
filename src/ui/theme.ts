export const colors = {
  canvas: '#F8FAFC',
  surface: '#FFFFFF',
  surfaceMuted: '#F1F5F9',
  border: '#E2E8F0',
  textPrimary: '#0F172A',
  textSecondary: '#475569',
  textMuted: '#64748B',
  accent: '#0284C7',
  accentSoft: '#E0F2FE',
  success: '#15803D',
  successSoft: '#DCFCE7',
  warning: '#B45309',
  warningSoft: '#FEF3C7',
  danger: '#DC2626',
  dangerSoft: '#FEE2E2',
} as const;

export const spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
} as const;

export const radius = {
  sm: 8,
  md: 12,
  lg: 16,
  pill: 999,
} as const;

export const typography = {
  tabularNums: { fontVariant: ['tabular-nums'] as const },
  title: {
    fontSize: 28,
    fontWeight: '700' as const,
    lineHeight: 34,
    color: colors.textPrimary,
  },
  heading: {
    fontSize: 20,
    fontWeight: '700' as const,
    lineHeight: 26,
    color: colors.textPrimary,
  },
  subheading: {
    fontSize: 16,
    fontWeight: '600' as const,
    lineHeight: 22,
    color: colors.textPrimary,
  },
  body: {
    fontSize: 15,
    fontWeight: '400' as const,
    lineHeight: 21,
    color: colors.textPrimary,
  },
  bodyStrong: {
    fontSize: 15,
    fontWeight: '600' as const,
    lineHeight: 21,
    color: colors.textPrimary,
  },
  caption: {
    fontSize: 13,
    fontWeight: '500' as const,
    lineHeight: 18,
    color: colors.textSecondary,
  },
  amountHero: {
    fontSize: 32,
    fontWeight: '700' as const,
    lineHeight: 38,
    color: colors.textPrimary,
    fontVariant: ['tabular-nums'] as const,
  },
  amountRow: {
    fontSize: 16,
    fontWeight: '600' as const,
    lineHeight: 22,
    color: colors.textPrimary,
    fontVariant: ['tabular-nums'] as const,
  },
} as const;

export const badges = {
  spend: {
    backgroundColor: colors.accentSoft,
    textColor: colors.accent,
  },
  nonSpend: {
    backgroundColor: colors.successSoft,
    textColor: colors.success,
  },
  excluded: {
    backgroundColor: colors.surfaceMuted,
    textColor: colors.textSecondary,
  },
  warning: {
    backgroundColor: colors.warningSoft,
    textColor: colors.warning,
  },
  error: {
    backgroundColor: colors.dangerSoft,
    textColor: colors.danger,
  },
} as const;
