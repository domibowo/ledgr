/** A rectangle in percent (0–100) of the screenshot's width and height, so it stays exact at any display size. */
export type Box = { x: number; y: number; w: number; h: number }

export type Mark = { n: number; key: string; label: string; box: Box }

/**
 * Pairs each label with the box measured for its key. Numbers follow the order of the labels (the order the text
 * walks through the screen). A label whose key was never measured is an error: it means the page and the screenshot
 * have drifted apart, and a silently missing box would mislead the reader.
 */
export function placeMarks(boxes: Record<string, Box>, labels: Record<string, string>): Mark[] {
  return Object.entries(labels).map(([key, label], i) => {
    const box = boxes[key]
    if (!box) throw new Error(`Shot: no measured box for "${key}" (known: ${Object.keys(boxes).join(', ') || 'none'})`)
    return { n: i + 1, key, label, box }
  })
}
