"use client";

export default function AppTabs<T extends string>({ id, label, value, options, onChange, disabled, className = "" }: {
  id: string; label: string; value: T; options: { value: T; label: string; panel: string }[];
  onChange: (value: T) => void; disabled?: boolean; className?: string;
}) {
  return <div className={`app-tabs ${className}`} role="tablist" aria-label={label}>
    {options.map((option, index) => <button key={option.value} id={`${id}-${option.value}`} role="tab" aria-selected={value === option.value} aria-controls={option.panel} tabIndex={value === option.value ? 0 : -1} disabled={disabled} onClick={() => onChange(option.value)} onKeyDown={event => {
      const next = event.key === "Home" ? 0 : event.key === "End" ? options.length - 1 : event.key === "ArrowRight" ? (index + 1) % options.length : event.key === "ArrowLeft" ? (index - 1 + options.length) % options.length : -1;
      if (next < 0) return;
      event.preventDefault(); onChange(options[next].value); document.getElementById(`${id}-${options[next].value}`)?.focus();
    }}>{option.label}</button>)}
  </div>;
}
