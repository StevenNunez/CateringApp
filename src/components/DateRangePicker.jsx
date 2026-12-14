import { quickRanges } from '../shared/operations';

/** Rango de fechas con atajos (Hoy, Mañana, Esta semana...). value: { from, to } */
export default function DateRangePicker({ value, onChange, label = 'Fechas' }) {
  const ranges = quickRanges();
  const field =
    'p-2 rounded-lg border border-secondary bg-background dark:bg-dark-background text-foreground dark:text-dark-foreground';
  return (
    <fieldset className="flex flex-wrap items-end gap-3 print:hidden">
      <legend className="sr-only">{label}</legend>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Atajos de fechas">
        {ranges.map((r) => {
          const active = r.from === value.from && r.to === value.to;
          return (
            <button
              key={r.id}
              type="button"
              onClick={() => onChange({ from: r.from, to: r.to })}
              aria-pressed={active}
              className={`px-3 py-1.5 rounded-full text-sm border ${
                active ? 'bg-primary border-primary font-semibold' : 'border-secondary hover:bg-secondary/40'
              }`}
            >
              {r.label}
            </button>
          );
        })}
      </div>
      <label className="text-sm">
        Desde
        <input
          type="date"
          value={value.from}
          max={value.to || undefined}
          onChange={(e) => e.target.value && onChange({ ...value, from: e.target.value })}
          className={`block ${field}`}
        />
      </label>
      <label className="text-sm">
        Hasta
        <input
          type="date"
          value={value.to}
          min={value.from || undefined}
          onChange={(e) => e.target.value && onChange({ ...value, to: e.target.value })}
          className={`block ${field}`}
        />
      </label>
    </fieldset>
  );
}
