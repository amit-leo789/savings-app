import type { Category } from './types';

type Seed = Omit<Category, 'id' | 'order'>;

export const DEFAULT_CATEGORIES: Seed[] = [
  { name: 'דיור', icon: '🏠', kind: 'expense' },
  { name: 'חשבונות הבית', icon: '💡', kind: 'expense' },
  { name: 'סופר', icon: '🛒', kind: 'expense' },
  { name: 'אוכל בחוץ', icon: '🍔', kind: 'expense' },
  { name: 'רכב ודלק', icon: '🚗', kind: 'expense' },
  { name: 'תחבורה', icon: '🚌', kind: 'expense' },
  { name: 'תקשורת', icon: '📱', kind: 'expense' },
  { name: 'מנויים', icon: '📺', kind: 'expense' },
  { name: 'ביטוחים', icon: '🛡️', kind: 'expense' },
  { name: 'בריאות', icon: '💊', kind: 'expense' },
  { name: 'ביגוד', icon: '👕', kind: 'expense' },
  { name: 'בילויים', icon: '🎉', kind: 'expense' },
  { name: 'קניות', icon: '🛍️', kind: 'expense' },
  { name: 'מתנות', icon: '🎁', kind: 'expense' },
  { name: 'חופשות', icon: '✈️', kind: 'expense' },
  { name: 'עמלות בנק', icon: '🏦', kind: 'expense' },
  { name: 'אחר', icon: '📦', kind: 'expense' },
  { name: 'משכורת', icon: '💼', kind: 'income' },
  { name: 'הכנסה נוספת', icon: '💵', kind: 'income' },
  { name: 'החזרים', icon: '↩️', kind: 'income' },
  { name: 'אחר', icon: '➕', kind: 'income' },
];

export const SAVINGS_TYPES = [
  'קרן השתלמות',
  'פנסיה',
  'קופת גמל',
  'קופת גמל להשקעה',
  'ביטוח מנהלים',
  'פוליסת חיסכון',
  'תיק מניות',
  'פיקדון',
  'חיסכון לכל ילד',
  'קריפטו',
  'מזומן בצד',
  'אחר',
];

export const PROVIDERS = [
  'אלטשולר שחם',
  'אנליסט',
  'הראל',
  'הפניקס',
  'ילין לפידות',
  'כלל',
  'מגדל',
  'מור',
  'מיטב',
  'מנורה מבטחים',
  'אינפיניטי',
  'פסגות',
  'בנק הפועלים',
  'בנק לאומי',
  'בנק דיסקונט',
  'מזרחי טפחות',
  'הבינלאומי',
  'IBI',
  'אקסלנס',
];

export const ICON_CHOICES = [
  '🏠', '💡', '🛒', '🍔', '☕', '🚗', '⛽', '🚌', '📱', '📺', '🛡️', '💊', '👕', '🎉', '🛍️', '🎁',
  '✈️', '🏦', '📦', '💼', '💵', '↩️', '➕', '🐶', '👶', '🎓', '💪', '🎮', '📚', '💇', '🔧', '🚬',
  '🍺', '🎬', '⚽', '🏥', '🧾', '💳', '🏍️', '🅿️', '🎯', '🏖️', '💍', '🏡', '🚀', '🧳', '💻', '🎵',
];
