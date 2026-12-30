import './TabBar.css';

export interface Tab { id: string; name: string }

export interface TabBarProps {
  tabs: readonly Tab[];
  current: string;
  onChange: (id: string) => void;
  /** During a solve or a drill. */
  hidden?: boolean;
}

export function TabBar({ tabs, current, onChange, hidden }: TabBarProps) {
  return (
    <nav class="tab-bar" data-hidden={hidden || undefined} inert={hidden} aria-label="Sections">
      {tabs.map(({ id, name }) => (
        <button key={id} type="button" aria-current={id === current ? 'page' : undefined} onClick={() => onChange(id)}>{name}</button>
      ))}
    </nav>
  );
}
