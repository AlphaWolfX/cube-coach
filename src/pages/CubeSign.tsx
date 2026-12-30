import { useApp, useRouter } from '../app/context';
import { Battery, IconButton } from '../ui';

/** The way into Settings, in the corner of each tab: the cube's battery, or sliders when there's no cube. */
export function CubeSign() {
  const { status, battery } = useApp().link;
  const router = useRouter();
  const percent = status.value === 'on' ? battery.value : null;
  return (
    <IconButton icon={percent === null ? 'settings' : <Battery percent={percent} />}
      label={percent === null ? 'Settings' : `Cube at ${percent}%. Settings`} onPress={() => router.go('settings')} />
  );
}
