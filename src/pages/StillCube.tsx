import './StillCube.css';
import { useEffect, useState } from 'preact/hooks';
import { type Still, still } from '../view3d';

/** A picture of the cube. Its size in the layout is up to the page; `size` is how sharp it has to be. */
export function StillCube({ of }: { of: Still }) {
  const [source, setSource] = useState<string>();
  useEffect(() => {
    let gone = false;
    still(of).then((image) => { if (!gone) setSource(image); }, console.error);
    return () => { gone = true; };
  }, [JSON.stringify(of)]);
  return <img class="still-cube" src={source} alt="" data-ready={!!source || undefined} />;
}
