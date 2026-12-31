import { useApp } from '../app/context';
import './CrossPlan.css';

/** With the coach on every step, before the first turn: the whole cross to think through, an edge at a time and for as long as they like. */
export function CrossPlan() {
  const { stuck } = useApp();
  const plan = stuck.plan.value;
  if (!plan) return null;
  const at = Math.min(stuck.planAt.value, plan.edges.length - 1);
  const first = plan.edges.findIndex(({ isIn }) => !isIn);
  return (
    <div class="cross-plan">
      <p class="cross-plan-title body second centre">{plan.title}</p>
      <div class="cross-plan-edges" role="group" aria-label="The order they go in">
        {plan.edges.map(({ edge, colour, isIn }, i) => (
          <button key={edge} type="button" data-edge={edge} data-in={isIn || undefined} aria-pressed={i === at} aria-label={isIn ? `${colour} edge, in already` : `${i - first + 1}: ${colour} edge`} onClick={() => stuck.lookAt(i)}>
            <span aria-hidden="true">{isIn ? '' : i - first + 1}</span>
          </button>
        ))}
      </div>
      <p class="cross-plan-idea body centre" role="status">{plan.edges[at].text}</p>
    </div>
  );
}
