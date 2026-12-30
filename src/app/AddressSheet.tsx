import { useEffect, useState } from 'preact/hooks';
import { isPhone, isWindows } from '../bluetooth/device';
import { normaliseAddress } from '../bluetooth/transport';
import { Button, Field, Sheet } from '../ui';
import { useApp } from './context';

/** Asks for the cube's Bluetooth address, for browsers that keep it to themselves. */
export function AddressSheet() {
  const { asking } = useApp().link;
  const open = asking.value !== null;
  const [text, setText] = useState('');
  const [problem, setProblem] = useState('');
  useEffect(() => { if (open) { setText(''); setProblem(''); } }, [open]);
  const save = () => {
    if (normaliseAddress(text)) asking.value?.answer(text);
    else setProblem('It’s 12 letters and digits, like AB:12:34:56:78:9A.');
  };
  return (
    <Sheet open={open} onClose={() => asking.value?.answer(null)} label="Your cube’s address">
      <div class="stack">
        <Where />
        <Field value={text} onInput={setText} label="MAC address" hint="AB:12:34:56:78:9A" problem={problem} capitals onEnter={save} />
        <Button onPress={save}>Continue</Button>
      </div>
    </Sheet>
  );
}

/** Pages can't open this one themselves. Edge has it too, and understands the name. */
const DEVICES = 'chrome://bluetooth-internals/#devices';

/** Where to find it, only once for each cube. */
function Where() {
  const [copied, setCopied] = useState(false);
  if (isPhone()) return <p class="body">Copy your cube’s MAC address from its settings in the GAN app.</p>;
  if (!isWindows()) return <p class="body">Open Cube Coach on your phone: it’s in Settings, Cube.</p>;
  return (
    <>
      <p class="body">Open this in a new tab, press Start Scan and copy the address beside your cube.</p>
      <Button kind="quiet" onPress={() => void navigator.clipboard?.writeText(DEVICES).then(() => setCopied(true), () => {})}>{copied ? 'Copied' : DEVICES}</Button>
      <p class="small second centre">It’s also on your phone, in Settings, Cube.</p>
    </>
  );
}
