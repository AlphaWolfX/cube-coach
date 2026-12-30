import './TabBar.css';
import { Icon, type IconName } from './Icon';

export interface Tab { id: string; icon: IconName; /** Said aloud. */ label: string }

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
      {tabs.map(({ id, icon, label }) => (
        <button key={id} type="button" aria-label={label} aria-current={id === current ? 'page' : undefined} onClick={() => onChange(id)}>
          <Icon name={icon} size={26} />
        </button>
      ))}
    </nav>
  );
}
