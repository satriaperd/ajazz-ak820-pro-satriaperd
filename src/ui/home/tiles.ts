/** Made by firmware/theme/make-web.py. Don't edit by hand. */
export const FONTS = {
  icon: { y: 0, w: 16, h: 16 },
  clockS: { y: 16, w: 11, h: 17 },
  clockL: { y: 33, w: 18, h: 26 },
  percent: { y: 59, w: 6, h: 10 },
  ampm: { y: 69, w: 12, h: 8 },
  date: { y: 77, w: 5, h: 12 },
  month: { y: 89, w: 45, h: 12 },
  title: { y: 101, w: 7, h: 15 },
} as const;
/** Width of each month's name with the space after it. The tile is right-aligned. */
export const MONTH_WIDTHS = [34, 37, 27, 21, 19, 22, 18, 30, 45, 34, 43, 42] as const;
