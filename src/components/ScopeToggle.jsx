import { SCOPES } from '../utils/scope';

// Full season / Bowls only switch for the standings and stats views.
export default function ScopeToggle({ scope, onChange }) {
  return (
    <div role="group" aria-label="Standings scope" className="inline-flex rounded-full border border-line bg-white p-0.5 mb-4">
      {Object.entries(SCOPES).map(([key, label]) => (
        <button key={key} type="button" aria-pressed={scope === key} onClick={() => onChange(key)}
          className={`px-3 py-1 rounded-full text-xs font-semibold transition-colors ${
            scope === key ? 'bg-crimson text-white' : 'text-muted hover:text-ink'}`}>
          {label}
        </button>
      ))}
    </div>
  );
}
