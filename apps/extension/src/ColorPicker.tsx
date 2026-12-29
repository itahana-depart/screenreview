import { COLOR_IDS, COLORS, type ColorId } from '../../../packages/schema/src'

export const ColorPicker = ({ value, onChange }: { value: ColorId; onChange(color: ColorId): void }) => (
  <div className="colors" role="group" aria-label="色">
    {COLOR_IDS.map((id) => (
      <button key={id} type="button" title={COLORS[id].label} aria-label={COLORS[id].label} aria-pressed={id === value} style={{ '--c': COLORS[id].hex } as React.CSSProperties} onClick={() => onChange(id)} />
    ))}
  </div>
)
