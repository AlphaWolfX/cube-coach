import './Settings.css';
import { Capacitor } from '@capacitor/core';
import { useEffect, useRef, useState } from 'preact/hooks';
import { useApp } from '../app/context';
import { Page } from '../app/Pages';
import { plural } from '../app/words';
import { COLOUR } from '../cube/hold';
import { NEW_KEY_URL } from '../storage/github';
import { Button, Field, Icon, List, Row, Segmented, Sheet, Toggle, turnText } from '../ui';
import type { BackupAction } from '../app/backup';
import { FAILED, bringBack } from './changes';
import { resultSpoken, resultText, when } from './numbers';

/** Everything that can be chosen, one line each. */
export function SettingsPage() {
  const { settings, link, backup, library } = useApp();
  const [sheet, setSheet] = useState<'backup' | 'cube' | 'deleted' | null>(null);
  const close = () => setSheet(null);
  const connected = link.status.value === 'on';
  const { inspection, steps } = settings;
  const deleted = library.deleted.value;
  // The last one brought back leaves nothing to show.
  const showsDeleted = sheet === 'deleted' && deleted.length > 0;
  return (
    <Page back scroll>
      <div style={{ height: 'var(--12)' }} />
      <List>
        <Row before={<Icon name="time" />} after={<Toggle label="Inspection countdown" on={inspection.value} onChange={(on) => { inspection.value = on; }} />}>Inspection</Row>
        <Row before={<Icon name={steps.value} />} after={
          <Segmented label="Steps of a solve" value={steps.value} onChange={(value) => { steps.value = value; }}
            options={[{ value: 'ring', text: 'Ring' }, { value: 'bar', text: 'Bar' }]} />}>Steps</Row>
        {backup && (
          <Row before={<Icon name="backup" />} chevron onPress={() => setSheet('backup')}
            after={backup.problem.value ? 'Not working' : { starting: '', off: 'Off', on: 'On' }[backup.state.value]}>Backup</Row>
        )}
        <Row before={<Icon name="cube" />} chevron onPress={() => setSheet('cube')} after={connected ? link.name.value : 'Not connected'}>Cube</Row>
        {Capacitor.isNativePlatform() && <Row before={<Icon name="cube" />} chevron onPress={() => void link.disconnect().finally(() => { location.href = 'lab/index.html'; })}>Compare cubes</Row>}
        {deleted.length > 0 && <Row before={<Icon name="delete" />} chevron onPress={() => setSheet('deleted')} after={String(deleted.length)}>Deleted solves</Row>}
      </List>
      {backup && <Sheet open={sheet === 'backup'} onClose={close} label="Backup"><BackupChoices /></Sheet>}
      <Sheet open={sheet === 'cube'} onClose={close} label="Cube"><CubeChoices /></Sheet>
      <Sheet open={showsDeleted} onClose={close} label="Deleted solves"><DeletedSolves /></Sheet>
    </Page>
  );
}

function DeletedSolves() {
  const { library } = useApp();
  return (
    <div class="stack">
      <List>
        {library.deleted.value.map((solve) => (
          <Row key={solve.id} detail={when(solve.at)} after={
            <Button kind="quiet" label={`Bring back ${resultSpoken(solve)}, ${when(solve.at)}`} onPress={() => void bringBack(library, solve.id)}>Bring back</Button>
          }>{resultText(solve)}</Row>
        ))}
      </List>
      <p class="small second centre">Kept for 30 days</p>
    </div>
  );
}

function BackupChoices() {
  const backup = useApp().backup!;
  const [key, setKey] = useState('');
  const file = useRef<HTMLInputElement>(null);
  const busy = backup.busy.value;
  const outcome = backup.outcome.value;
  const problem = backup.problem.value;
  const last = backup.lastAt.value;
  const on = backup.state.value === 'on';
  // A key that stopped working can be replaced without turning anything off first.
  const wantsKey = !on || /\bkey\b/.test(problem) || (!!outcome?.failed && /\bkey\b/.test(outcome.text));
  useEffect(() => () => { backup.outcome.value = null; }, [backup]);
  const turnOn = () => void backup.connect(key).then((worked) => { if (worked) setKey(''); });
  const status = problem || (backup.waiting.value ? `${plural(backup.waiting.value, 'change')} waiting to be backed up.`
    : last ? `Last backup: ${when(new Date(last).toISOString())}` : 'Everything is backed up.');
  /** Said where it was asked for: at the button, or in its own row. */
  const said = (...asked: BackupAction[]) => (outcome && asked.includes(outcome.asked) ? outcome.text : '');
  const row = (asked: BackupAction, text: string, onPress: () => void) => (
    <Row onPress={onPress} detail={said(asked) && <span role="status">{said(asked)}</span>}>{text}</Row>
  );
  return (
    <div class="stack">
      {!wantsKey ? (
        <>
          <p class={`body centre${problem ? '' : ' second'}`} role="status">{said('connect', 'now') || status}</p>
          <Button busy={!!busy} onPress={() => void backup.now()}>{busy || 'Back up now'}</Button>
        </>
      ) : (
        <>
          <p class="body">
            {problem && `${problem} `}Keeps a copy of every solve in your own private GitHub. First <a class="settings-link" href={NEW_KEY_URL} target="_blank" rel="noopener">make a key</a> that
            can open only cube-coach-data.
          </p>
          <Field secret value={key} onInput={setKey} label="Backup key" hint="github_pat_…" onEnter={turnOn}
            problem={outcome?.failed ? said('connect') : ''} />
          <Button busy={!!busy} disabled={!key.trim()} onPress={turnOn}>{busy || 'Turn on backup'}</Button>
          {said('forget') && <p class="body second centre" role="status">{said('forget')}</p>}
        </>
      )}
      <List>
        {on && row('restore', 'Restore', () => void backup.restore())}
        {row('export', 'Export everything', () => void backup.export())}
        {row('import', 'Import a file', () => file.current!.click())}
        {on && <Row onPress={() => void backup.forget()}>Turn off</Row>}
      </List>
      <input ref={file} type="file" hidden onChange={(event) => {
        const input = event.currentTarget;
        if (input.files?.[0]) void backup.import(input.files[0]).then(() => { input.value = ''; });
      }} />
    </div>
  );
}

function CubeChoices() {
  const { link } = useApp();
  const [details, setDetails] = useState(false);
  /** What came of it, in place of the advice. */
  const [recentred, setRecentred] = useState('');
  const [marked, setMarked] = useState('');
  if (link.status.value !== 'on') {
    return (
      <div class="stack">
        {link.problem.value && <p class="body second centre">{link.problem.value}</p>}
        {link.status.value !== 'unsupported' && (
          <Button busy={link.status.value === 'connecting'} onPress={() => void link.connect()}>
            {link.status.value === 'connecting' ? 'Connecting' : 'Connect cube'}
          </Button>
        )}
      </div>
    );
  }
  return (
    <List>
      <Row detail={<span role="status">{recentred || 'First hold it white up, green facing you'}</span>}
        onPress={() => { link.recentre(); setRecentred('Done. White is up, green is facing you'); }}>Recentre</Row>
      <Row detail={<span role="status">{marked || 'If yours is solved and the one on screen isn’t'}</span>}
        onPress={() => void link.markSolved().then((worked) => setMarked(worked ? 'Done. Both are solved' : FAILED))}>Mark as solved</Row>
      <Row onPress={() => void link.disconnect()}>Disconnect</Row>
      <Row onPress={() => setDetails(!details)} detail={details && <CubeDetails />}>Details</Row>
    </List>
  );
}

/** What the connection knows, for finding out what's wrong. */
function CubeDetails() {
  const { link } = useApp();
  const [rate, setRate] = useState(0);
  useEffect(() => {
    let before = link.tilts;
    const timer = setInterval(() => { setRate(link.tilts - before); before = link.tilts; }, 1_000);
    return () => clearInterval(timer);
  }, [link]);
  const { read, recovered, corrections } = link.counts.value;
  const { model, firmware } = link.info.value;
  const grip = link.grip.value;
  const facts: [string, string | number][] = [
    ['Battery', `${link.battery.value ?? '–'}%`],
    ['Model', model ?? '–'],
    ['Firmware', firmware ?? '–'],
    ['Up', grip ? COLOUR[grip.up] : '–'],
    ['In front', grip ? COLOUR[grip.front] : '–'],
    ['Solved', link.solved ? 'Yes' : 'No'],
    ['Turns read', read],
    ['Turns recovered', recovered],
    ['Corrections', corrections],
    ['Tilts a second', rate],
    ['Last turns', link.turns.value.map(turnText).join(' ') || '–'],
  ];
  return <span class="settings-details">{facts.map(([name, value]) => <span key={name}><span>{name}</span><span>{value}</span></span>)}</span>;
}
