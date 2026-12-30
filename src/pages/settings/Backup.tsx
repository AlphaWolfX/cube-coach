import type { ComponentChildren } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { useApp } from '../../app/context';
import { plural } from '../../app/words';
import { BACKUP_REPO, NEW_KEY_URL, NEW_REPO_URL } from '../../storage/github';
import { Button, Field, Icon, List, Row, Sheet } from '../../ui';
import { when } from '../numbers';

/** A copy of everything in the person's own private GitHub: setting it up, and how it's doing. */
export function BackupSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  return <Sheet open={open} onClose={onClose} label="Backup"><Backup /></Sheet>;
}

function Backup() {
  const backup = useApp().backup!;
  const { value: problem } = backup.problem;
  useEffect(() => () => { backup.outcome.value = null; }, [backup]);
  // A key that stopped working can be replaced without turning anything off first.
  const wantsKey = backup.state.value === 'off' || /\bkey\b/.test(problem);
  return wantsKey ? <SetUp problem={problem} /> : <Running problem={problem} />;
}

const isKey = (text: string) => /^(github_pat_|ghp_)\w+$/.test(text.trim());
const visit = (url: string) => { open(url, '_blank', 'noopener'); };

/** Two pages on GitHub that are filled in already, and then the key. */
function SetUp({ problem }: { problem: string }) {
  const backup = useApp().backup!;
  const [visited, setVisited] = useState<readonly string[]>([]);
  /** What's in the field. Null until it's needed: pasting usually takes only the button. */
  const [typed, setTyped] = useState<string | null>(null);
  const [notKey, setNotKey] = useState(false);
  const busy = backup.busy.value;
  const outcome = backup.outcome.value;

  const connect = (text: string) => {
    setNotKey(!isKey(text));
    if (isKey(text)) void backup.connect(text);
  };
  const paste = async () => {
    // Not every phone lets an app read what was copied.
    const text = await navigator.clipboard?.readText().catch(() => null) ?? null;
    if (text === null) setTyped('');
    else connect(text);
  };
  const page = (url: string, name: string, detail: ComponentChildren) => (
    <Row before={<span class="settings-step">{visited.includes(url) ? <Icon name="check" /> : url === NEW_REPO_URL ? 1 : 2}</span>} chevron detail={detail}
      onPress={() => { visit(url); setVisited([...visited, url]); }}>{name}</Row>
  );
  const wrong = notKey ? 'That isn’t a key. Copy it on GitHub, then come back.' : outcome?.failed ? outcome.text : problem;
  return (
    <div class="stack">
      <p class="body">A copy of every solve, in your own private GitHub.</p>
      <List>
        {page(NEW_REPO_URL, 'Make a repository', 'It’s filled in. Press Create repository.')}
        {page(NEW_KEY_URL, 'Make its key', <>Under Only select repositories, pick <span class="settings-name">{BACKUP_REPO}</span>. Generate it and copy it.</>)}
      </List>
      {typed !== null && (
        <Field secret value={typed} label="Key" hint="Paste the key here" onEnter={() => connect(typed)}
          onInput={(text) => { setTyped(text); if (isKey(text)) connect(text); }} />
      )}
      {wrong && !busy && <p class="body settings-status" role="alert">{wrong}</p>}
      {outcome && !outcome.failed && <p class="body second" role="status">{outcome.text}</p>}
      {(typed === null || busy) && <Button busy={!!busy} onPress={() => void paste()}>{busy || 'Paste the key'}</Button>}
    </div>
  );
}

function Running({ problem }: { problem: string }) {
  const backup = useApp().backup!;
  const busy = backup.busy.value;
  const waiting = backup.waiting.value;
  const last = backup.lastAt.value;
  const outcome = backup.outcome.value;
  const status = problem || (waiting ? `${plural(waiting, 'change')} still to back up.` : 'Everything is backed up.');
  return (
    <div class="stack">
      <div class="centre">
        <p class="body settings-status" role="status">{outcome?.asked === 'connect' ? outcome.text : status}</p>
        {last && <p class="small second">Last backup {when(new Date(last).toISOString())}</p>}
      </div>
      <List>
        <Row onPress={() => void backup.restore()} detail={outcome?.asked === 'restore' && <span role="status">{outcome.text}</span>}>Bring back from GitHub</Row>
        <Row onPress={() => void backup.forget()}>Turn off</Row>
      </List>
      {(problem || waiting > 0 || busy) && <Button busy={!!busy} onPress={() => void backup.now()}>{busy || 'Back up now'}</Button>}
    </div>
  );
}
