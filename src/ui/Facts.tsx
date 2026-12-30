import './Facts.css';

/** A few small numbers side by side, each with what it is below it. */
export function Facts({ facts }: { facts: readonly { name: string; value: string }[] }) {
  if (!facts.length) return null;
  return (
    <dl class="facts">
      {facts.map(({ name, value }) => (
        <div key={name}><dt class="small second">{name}</dt><dd class="body strong">{value}</dd></div>
      ))}
    </dl>
  );
}
