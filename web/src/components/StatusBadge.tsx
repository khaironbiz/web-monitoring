interface StatusBadgeProps {
  isUp?: boolean | null;
  size?: 'sm' | 'md';
  label?: string;
}

export function StatusBadge({ isUp, size = 'md', label }: StatusBadgeProps) {
  const sizeClass = size === 'sm' ? 'px-2 py-0.5 text-xs' : 'px-2.5 py-1 text-xs';

  if (isUp === undefined || isUp === null) {
    return (
      <span
        className={`inline-flex items-center gap-1.5 rounded-full font-medium bg-slate-100 text-slate-600 ring-1 ring-inset ring-slate-200 ${sizeClass}`}
      >
        <span className="h-1.5 w-1.5 rounded-full bg-slate-400" />
        {label ?? 'Menunggu'}
      </span>
    );
  }

  if (isUp) {
    return (
      <span
        className={`inline-flex items-center gap-1.5 rounded-full font-semibold bg-emerald-50 text-emerald-700 ring-1 ring-inset ring-emerald-600/20 ${sizeClass}`}
      >
        <span className="relative flex h-2 w-2">
          <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
          <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500" />
        </span>
        {label ?? 'UP'}
      </span>
    );
  }

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full font-semibold bg-rose-50 text-rose-700 ring-1 ring-inset ring-rose-600/20 ${sizeClass}`}
    >
      <span className="relative flex h-2 w-2">
        <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-rose-400 opacity-75" />
        <span className="relative inline-flex rounded-full h-2 w-2 bg-rose-500" />
      </span>
      {label ?? 'DOWN'}
    </span>
  );
}
