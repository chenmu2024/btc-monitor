/**
 * Formats a large number into Chinese units (万, 亿, 万亿).
 * Example: 12345678 -> 1234.56万, 1234567890 -> 12.34亿, 1234567890000 -> 1.23万亿
 */
export const formatLargeNumber = (num: number): string => {
  const absNum = Math.abs(num);
  
  if (absNum >= 1000000000000) {
    return (num / 1000000000000).toFixed(2) + '万亿';
  } else if (absNum >= 100000000) {
    return (num / 100000000).toFixed(2) + '亿';
  } else if (absNum >= 10000) {
    return (num / 10000).toFixed(2) + '万';
  }
  return num.toFixed(2);
};

/**
 * Formats percentage.
 */
export const formatPercent = (num: number): string => {
  return (num > 0 ? '+' : '') + num.toFixed(2) + '%';
};

/**
 * Formats ratio with high precision for small numbers.
 */
export const formatRatio = (num: number): string => {
  return (num * 100).toFixed(4) + '%';
};

/**
 * Helper to determine color based on value.
 */
export const getValueColor = (val: number) => {
  if (val > 0) return 'text-[#0ecb81]'; // Binance Green
  if (val < 0) return 'text-[#f6465d]'; // Binance Red
  return 'text-gray-400';
};