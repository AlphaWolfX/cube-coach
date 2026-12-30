import { type Turn, applyTurn } from '../cube/state';
import { $, show } from '../pages/dom';
import { ENTRY_NAMES, type EntryName, type Loaded, isAvailable, isNative, load } from './entries';
import { type Pose, REFERENCES, SHOTS, poseOf } from './references';

/** A new cube glides to the current angle out of sight, so that switching never shows it moving. */
const SETTLE_MS = 320;

interface Slot {
  box: HTMLElement;
  loading: Promise<Loaded> | null;
  loaded: Loaded | null;
  /** The version of the cube it shows, and how far it has turned its white centre. */
  seen: number;
  spin: number;
}

/** The square with the cube: one entry at a time, or a Blender picture of the same pose. */
export class Stage {
  /** What every entry should be showing. */
  readonly cube: Pose = poseOf(SHOTS.scrambled);
  /** The entry on screen, or behind the Blender picture. */
  live: EntryName = 'A';
  chosen: EntryName | 'blender' = 'A';
  /** While matching a Blender picture, the real cube's tilt is ignored until a layer turns. */
  matching = false;

  private readonly slots = new Map<EntryName, Slot>();
  private readonly host = $('stage');
  private readonly image = $<HTMLImageElement>('reference');
  private version = 0;
  private reference = -1;

  constructor(private readonly changed: () => void) {}

  get loaded(): Loaded | null { return this.slots.get(this.live)?.loaded ?? null; }

  async choose(name: EntryName | 'blender'): Promise<void> {
    this.chosen = name;
    this.changed();
    if (name === 'blender') { this.showReference(); return; }

    show('note', '');
    try {
      const target = await this.ready(name);
      const settle = target.seen !== this.version;
      this.bringUpToDate(target);
      if (settle) await new Promise((resolve) => setTimeout(resolve, SETTLE_MS));
      if (this.chosen !== name) return;
      for (const [other, { box }] of this.slots) box.classList.toggle('shown', other === name);
      document.documentElement.classList.toggle('see-through', isNative(name));
      this.image.hidden = true;
      this.live = name;
      // Something may have changed while it was settling.
      this.bringUpToDate(target);
      if (target.loaded!.standIn) show('note', 'Not finished yet. This is the app’s current cube.');
    } catch (error) {
      console.error(error);
      if (this.chosen !== name) return;
      show('note', `${name} couldn’t start: ${(error as Error).message}`);
    }
    this.changed();
  }

  step(by: 1 | -1): void {
    const usable = ENTRY_NAMES.filter(isAvailable);
    const next = usable[usable.indexOf(this.live) + by];
    if (next) void this.choose(next);
  }

  /** Changes what the cube shows. The entry on screen may have a smoother way to get there. */
  change(update: Partial<Pose>, smoothly?: (loaded: Loaded) => void): void {
    Object.assign(this.cube, update);
    this.version++;
    const target = this.slots.get(this.live);
    if (!target?.loaded) return;
    if (smoothly) { smoothly(target.loaded); target.seen = this.version; } else this.bringUpToDate(target);
  }

  turn(move: Turn, state = applyTurn(this.cube.state, move)): void {
    this.leaveReference();
    const spin = move.face === 'U' ? (this.cube.spin + move.quarters) % 4 : this.cube.spin;
    this.change({ state, spin }, () => this.turnEntry(move));
  }

  /** Turns the entry on screen without changing what it should show. */
  turnEntry(move: Turn): void {
    const target = this.slots.get(this.live);
    target?.loaded?.entry.turn(move);
    if (target && move.face === 'U') target.spin = (target.spin + move.quarters) % 4;
  }

  /** The Blender picture no longer matches once the cube moves, so go back to the live one. */
  leaveReference(): void {
    this.matching = false;
    const { turn } = this.cube;
    if (turn) this.change({ turn: undefined }, ({ entry }) => entry.setTurn(turn.face, 0));
    if (this.chosen === 'blender') void this.choose(this.live);
  }

  /** Puts everything right after the entry has been moved about on its own. */
  refresh(): void { this.change({}); }

  resize(): void { for (const { loaded } of this.slots.values()) loaded?.entry.resize(); }

  /** Stops every entry but the one on screen, so that only it uses the graphics chip. */
  unloadOthers(): void {
    for (const [name, { box, loaded }] of this.slots) {
      if (name === this.live) continue;
      loaded?.entry.dispose();
      box.remove();
      this.slots.delete(name);
    }
  }

  /** Tapping Blender again goes to the next picture. The live cube takes the same pose behind it. */
  private showReference(): void {
    if (!this.matching || !this.image.hidden) this.reference = (this.reference + 1) % REFERENCES.length;
    const { url, pose } = REFERENCES[this.reference];
    this.image.src = url;
    this.image.hidden = false;
    this.matching = true;
    show('note', '');
    // Changing nothing keeps the entries up to date, so going back to them is instant.
    const { cube } = this;
    if (cube.state !== pose.state || !cube.angle.equals(pose.angle) || cube.lit !== pose.lit || cube.spin !== pose.spin
      || cube.turn !== pose.turn) this.change({ turn: undefined, ...pose });
    this.changed();
  }

  private async ready(name: EntryName): Promise<Slot> {
    let slot = this.slots.get(name);
    if (!slot) {
      const box = document.createElement('div');
      box.className = 'view';
      this.host.prepend(box);
      slot = { box, loading: null, loaded: null, seen: -1, spin: 0 };
      this.slots.set(name, slot);
    }
    slot.loading ??= load(name, slot.box);
    try {
      slot.loaded = await slot.loading;
    } catch (error) {
      slot.box.remove();
      this.slots.delete(name);
      throw error;
    }
    return slot;
  }

  private bringUpToDate(slot: Slot): void {
    if (slot.seen === this.version || !slot.loaded) return;
    slot.seen = this.version;
    const { entry } = slot.loaded;
    const { state, spin, turn, lit, angle } = this.cube;
    entry.highlight(lit);
    // States don't say how far the white centre has turned, only turns do: so end on the turns it's missing.
    const missing = (spin - slot.spin + 4) % 4;
    entry.show(missing ? applyTurn(state, { face: 'U', quarters: (4 - missing) as Turn['quarters'] }) : state);
    if (missing) entry.turn({ face: 'U', quarters: missing as Turn['quarters'] });
    slot.spin = spin;
    if (turn) entry.setTurn(turn.face, turn.progress);
    entry.hold(angle);
  }
}
