export function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const total = Math.floor(seconds);
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

export function formatCount(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return '0';
  if (n >= 100000000) return `${(n / 100000000).toFixed(1).replace(/\.0$/, '')}亿`;
  if (n >= 10000) return `${(n / 10000).toFixed(1).replace(/\.0$/, '')}万`;
  if (n >= 1000) return `${(n / 1000).toFixed(1).replace(/\.0$/, '')}k`;
  return String(Math.floor(n));
}

export function coverStyle(gradient: [string, string, string]) {
  return {
    backgroundImage: `radial-gradient(circle at 22% 18%, ${gradient[0]} 0%, transparent 62%), radial-gradient(circle at 82% 24%, ${gradient[1]} 0%, transparent 65%), linear-gradient(135deg, ${gradient[0]} 0%, ${gradient[1]} 52%, ${gradient[2]} 100%)`,
  };
}
