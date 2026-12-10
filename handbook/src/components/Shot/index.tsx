import React from 'react'
import useBaseUrl from '@docusaurus/useBaseUrl'
import { placeMarks, type Box } from './layout'
import styles from './styles.module.css'

// Every <name>.json that `yarn handbook:shots` wrote next to the screenshots. Read at build time, so a screenshot
// without its measurements (or a typo in `name`) fails the build instead of shipping a page with no boxes.
const measured = require.context('@site/static/shots', false, /\.json$/)

function loadBoxes(name: string): Record<string, Box> {
  const file = `./${name}.json`
  if (!measured.keys().includes(file)) throw new Error(`Shot: no screenshot data for "${name}" (run yarn handbook:shots)`)
  return measured(file) as Record<string, Box>
}

type Props = {
  /** The spec name in handbook/shots/specs.ts, i.e. the file name under static/shots without its extension. */
  name: string
  /** What the screenshot shows, for screen readers. */
  alt: string
  /** Measured key → what to tell the reader about it. The order here is the numbering. */
  labels: Record<string, string>
}

/** A screenshot with numbered boxes on the elements the text talks about, and the same list written out below. */
export default function Shot({ name, alt, labels }: Props): React.JSX.Element {
  const marks = placeMarks(loadBoxes(name), labels)
  const src = useBaseUrl(`/shots/${name}.png`)
  return (
    <figure className={styles.figure}>
      <div className={styles.frame}>
        <img className={styles.img} src={src} alt={alt} loading="lazy" />
        {marks.map(m => (
          <div key={m.key} className={styles.box} style={{ left: `${m.box.x}%`, top: `${m.box.y}%`, width: `${m.box.w}%`, height: `${m.box.h}%` }} aria-hidden="true">
            <span className={styles.badge}>{m.n}</span>
          </div>
        ))}
      </div>
      {marks.length > 0 && (
        <ol className={styles.legend}>
          {marks.map(m => <li key={m.key}>{m.label}</li>)}
        </ol>
      )}
    </figure>
  )
}
