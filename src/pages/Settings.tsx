import { useRef, useState } from 'preact/hooks';
import { useApp } from '../app/context';
import { Page } from '../app/Pages';
import { plural } from '../app/words';
import { COLOUR } from '../cube/hold';
import { NEW_KEY_URL } from '../storage/github';
import { Button, Field, Icon, List, Row, Segmented, Sheet, Toggle, toast } from '../ui';

export function SettingsPage() {
  const { settings, link, backup } = useApp();
  const [sheet, setSheet] = useState<'backup' | 'cube' | null>(null);
  const close = () => setSheet(null);
  const connected = link.status.value === 'on';
  const { inspection, steps } = settings;
  return (
    <Page back scroll>
      <div style={{ height: 'var(--12)' }} />
      <List>
        <Row before={<Icon name="time" />} after={<Toggle label="Inspection countdown" on={inspection.value} onChange={(on) => { inspection.value = on; }} />}>Inspection</Row>
        <Row before={<Icon name="ring" />} after={
          <Segmented label="Steps of a solve" value={steps.value} onChange={(value) => { steps.value = value; }}
            options={[{ value: 'ring', text: 'Ring' }, { value: 'bar', text: 'Bar' }]} />}>Steps</Row>
        {backup && (
          <Row before={<Icon name="backup" />} chevron onPress={() => setSheet('backup')}
            after={backup.problem.value ? <span class="red">Not working</span> : { starting: '', off: 'Off', on: 'On' }[backup.state.value]}>Backup</Row>
        )}
        <Row before={<Icon name="cube" />} chevron onPress={() => setSheet('cube')} after={connected ? link.name.value : 'Not connected'}>Cube</Row>
      </List>
      {backup && <Sheet open={sheet === 'backup'} onClose={close} label="Backup"><BackupChoices /></Sheet>}
      <Sheet open={sheet === 'cube'} onClose={close} label="Cube"><CubeChoices /></Sheet>
    </Page>
  );
}

function BackupChoices() {
  const backup = useApp().backup!;
  const [key, setKey] = useState('');
  const file = useRef<HTMLInputElement>(null);
  const busy = backup.busy.value;
  const outcome = backup.outcome.value;
  const turnOn = () => void backup.connect(key).then((worked) => { if (worked) setKey(''); });
  const last = backup.lastAt.value;
  const on = backup.state.value === 'on';
  const status = backup.problem.value
    || (!on ? '' : backup.waiting.value ? `${plural(backup.waiting.value, 'change')} waiting to be backed up.`
      : `Backed up${last ? ` ${new Date(last).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}` : ''}.`);
  return (
    <div class="stack">
      {on ? (
        <>
          <p class={`body${backup.problem.value ? ' red' : ''}`} role="status">{status}</p>
          <Button busy={!!busy} onPress={() => void backup.now()}>{busy || 'Back up now'}</Button>
        </>
      ) : (
        <>
          <p class="body">
            Your solves stay in your own private GitHub. <a class="strong" href={NEW_KEY_URL} target="_blank" rel="noopener">Make a key</a> for
            only the repository cube-coach-data, then paste it here.
          </p>
          <Field secret value={key} onInput={setKey} label="Backup key" hint="github_pat_…" onEnter={turnOn} />
          <Button busy={!!busy} disabled={!key.trim()} onPress={turnOn}>
            {busy || 'Turn on backup'}
          </Button>
        </>
      )}
      {outcome && <p class={`body centre${outcome.failed ? ' red' : ' second'}`} role="status">{outcome.text}</p>}
      <List>
        {on && <Row onPress={() => void backup.restore()}>Restore</Row>}
        <Row onPress={() => void backup.export()}>Export everything</Row>
        <Row onPress={() => file.current!.click()}>Import a file</Row>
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
  const { read, recovered, corrections } = link.counts.value;
  const { model, firmware } = link.info.value;
  const grip = link.grip.value;
  if (link.status.value !== 'on') {
    return (
      <div class="stack">
        {link.problem.value && <p class="body second centre">{link.problem.value}</p>}
        {link.status.value !== 'unsupported' && <Button busy={link.status.value === 'connecting'} onPress={() => void link.connect()}>Connect cube</Button>}
      </div>
    );
  }
  return (
    <List>
      <Row detail="First hold it white up, green facing you." onPress={() => { link.recentre(); toast('Recentred'); }}>Recentre</Row>
      <Row detail="If the cube on screen is wrong and yours is solved." onPress={() => void link.markSolved().then((worked) =>
        toast(worked ? 'Marked as solved' : 'That didn’t reach the cube. Try again.'))}>Mark as solved</Row>
      <Row onPress={() => void link.disconnect()}>Disconnect</Row>
      <Row onPress={() => setDetails(!details)} after={details ? '' : `${link.battery.value ?? '–'}%`}
        detail={details && [
          `Battery ${link.battery.value ?? '–'}%`,
          [model, firmware && `firmware ${firmware}`].filter(Boolean).join(', '),
          grip && `${COLOUR[grip.up]} up, ${COLOUR[grip.front]} in front`,
          `${plural(read, 'turn')} read, ${recovered} recovered, ${plural(corrections, 'correction')}`,
          link.turns.value.join(' '),
        ].filter(Boolean).map((line) => <span key={line} style={{ display: 'block' }}>{line}</span>)}>Details</Row>
    </List>
  );
}
