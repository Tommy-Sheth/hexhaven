import type { MoveGradeLabel } from '../types';

export const COACH_RANK_META: Readonly<
  Record<
    1 | 2 | 3,
    { hex: string; border: string; badgeBg: string; text: string; label: string }
  >
> = {
  1: {
    hex: '#F5C451',
    border: 'border-[#D99B26]',
    badgeBg: 'bg-[#D99B26]',
    text: 'text-[#1F140F]',
    label: '#1 Best',
  },
  2: {
    hex: '#CBD5E1',
    border: 'border-[#94A3B8]',
    badgeBg: 'bg-[#CBD5E1]',
    text: 'text-[#1E293B]',
    label: '#2 Strong',
  },
  3: {
    hex: '#D48A4E',
    border: 'border-[#B4692E]',
    badgeBg: 'bg-[#CD7F32]',
    text: 'text-[#1F140F]',
    label: '#3 Solid',
  },
};

export const MOVE_GRADE_META: Readonly<
  Record<
    MoveGradeLabel,
    {
      symbol: string;
      label: string;
      shortLabel: string;
      chipClass: string;
      textClass: string;
      borderClass: string;
      bgClass: string;
    }
  >
> = {
  BEST: {
    symbol: '✓',
    label: '✓ Best Move',
    shortLabel: '✓ Best',
    chipClass: 'bg-[#14532D] border-[#4ADE80]/70 text-[#DCFCE7]',
    textClass: 'text-[#86EFAC]',
    borderClass: 'border-[#4ADE80]/70',
    bgClass: 'bg-[#123320]',
  },
  GOOD: {
    symbol: '●',
    label: '● Good',
    shortLabel: '● Good',
    chipClass: 'bg-[#1C3E2A] border-[#86EFAC]/55 text-[#DCFCE7]',
    textClass: 'text-[#BBF7D0]',
    borderClass: 'border-[#86EFAC]/55',
    bgClass: 'bg-[#172B1F]',
  },
  INACCURACY: {
    symbol: '?!',
    label: '?! Inaccuracy',
    shortLabel: '?! Inacc.',
    chipClass: 'bg-[#45320F] border-[#FBBF24]/75 text-[#FEF3C7]',
    textClass: 'text-[#FDE68A]',
    borderClass: 'border-[#FBBF24]/75',
    bgClass: 'bg-[#2E210C]',
  },
  MISTAKE: {
    symbol: '?',
    label: '? Mistake',
    shortLabel: '? Mistake',
    chipClass: 'bg-[#54280F] border-[#FB923C]/75 text-[#FFEDD5]',
    textClass: 'text-[#FDBA74]',
    borderClass: 'border-[#FB923C]/75',
    bgClass: 'bg-[#361B0D]',
  },
  BLUNDER: {
    symbol: '??',
    label: '?? Blunder',
    shortLabel: '?? Blunder',
    chipClass: 'bg-[#5F1818] border-[#F87171]/80 text-[#FEE2E2]',
    textClass: 'text-[#FCA5A5]',
    borderClass: 'border-[#F87171]/80',
    bgClass: 'bg-[#3D1212]',
  },
};

export const ARCHETYPE_LABELS: Readonly<Record<string, string>> = {
  balanced: 'Balanced Builder',
  'city-dev-rush': 'Ore–Wheat–Sheep City Rush',
  'road-expansion': 'Road & Port Engine',
};
