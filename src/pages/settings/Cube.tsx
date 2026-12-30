import { useEffect, useState } from 'preact/hooks';
import { useApp } from '../../app/context';
import { COLOUR } from '../../cube/hold';
import { Button, List, Row, turnText } from '../../ui';
import { FAILED } from '../changes';

/** Connecting, and putting right what the app thinks of the cube. */
export function CubeChoices() {
  const { link, simulator } = useApp();
  const [details, setDetails] = useState(false);
  const [copied, setCopied] = useState(false);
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
        {simulator && <Button kind="quiet" onPress={() => location.assign(location.pathname)}>Use my real cube</Button>}
      </div>
    );
  }
  return (
    <List>
      <Row detail={<span role="status">{recentred || 'First hold it white up, green facing you'}</span>}
        onPress={() => { link.recentre(); setRecentred('Done. White is up, green is facing you'); }}>Recenter</Row>
      <Row detail={<span role="status">{marked || 'If yours is solved and the one on screen isn’t'}</span>}
        onPress={() => void link.markSolved().then((worked) => setMarked(worked ? 'Done. Both are solved' : FAILED))}>Mark as solved</Row>
      {!simulator && (
        <Row detail={<span role="status">{copied ? 'Copied' : 'To connect on a computer'}</span>} after={link.address.value}
          onPress={() => void navigator.clipboard?.writeText(link.address.value).then(() => setCopied(true), () => {})}>Address</Row>
      )}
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
