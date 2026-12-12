import { tr } from "../../../shared/text"
type Axis = { label: string; value: number | null; color: string }

const SIZE = 380
const CENTER = SIZE / 2
const RADIUS = 118
// Side room for long domain names such as “Raqamli savodxonlik”.
const GUTTER = 48

function point(index: number, count: number, radius: number) {
  const angle = -Math.PI / 2 + (2 * Math.PI * index) / count
  return [CENTER + radius * Math.cos(angle), CENTER + radius * Math.sin(angle)] as const
}

function splitLabel(label: string) {
  if (label.length <= 14) return [label]
  const middle = label.lastIndexOf(" ", Math.ceil(label.length / 2) + 3)
  return middle > 0 ? [label.slice(0, middle), label.slice(middle + 1)] : [label]
}

/** Current level (1–5) per skill domain. Unassessed domains sit at the centre and are listed as such. */
export function SkillRadar({ axes, title }: { axes: Axis[]; title: string }) {
  if (axes.length < 3) return null
  const count = axes.length
  const polygon = (radiusFor: (index: number) => number) =>
    axes.map((_, index) => point(index, count, radiusFor(index)).join(",")).join(" ")

  return (
    <figure className="m-0">
      <svg viewBox={`${-GUTTER} 0 ${SIZE + GUTTER * 2} ${SIZE}`} role="img" aria-labelledby="skill-radar-title" className="mx-auto h-auto w-full max-w-[27rem]">
        <title id="skill-radar-title">{title}</title>
        {[1, 2, 3, 4, 5].map((level) => (
          <polygon key={level} points={polygon(() => (RADIUS * level) / 5)} fill="none" stroke="var(--border)" strokeWidth={level === 5 ? 1.5 : 1} />
        ))}
        {axes.map((_, index) => {
          const [x, y] = point(index, count, RADIUS)
          return <line key={index} x1={CENTER} y1={CENTER} x2={x} y2={y} stroke="var(--border)" />
        })}
        <polygon
          points={polygon((index) => (RADIUS * (axes[index].value ?? 0)) / 5)}
          fill="color-mix(in srgb, var(--primary) 16%, transparent)"
          stroke="var(--primary)"
          strokeWidth={2}
          strokeLinejoin="round"
        />
        {axes.map((axis, index) => {
          const [x, y] = point(index, count, (RADIUS * (axis.value ?? 0)) / 5)
          return axis.value ? <circle key={`dot-${index}`} cx={x} cy={y} r={4} fill="var(--card)" stroke={axis.color} strokeWidth={2.5} /> : null
        })}
        {axes.map((axis, index) => {
          const [x, y] = point(index, count, RADIUS + 26)
          const anchor = Math.abs(x - CENTER) < 8 ? "middle" : x > CENTER ? "start" : "end"
          const lines = splitLabel(axis.label)
          return (
            <text key={`label-${index}`} x={x} y={y - ((lines.length - 1) * 7)} textAnchor={anchor} dominantBaseline="middle" className="fill-muted-foreground" fontSize={11} fontWeight={600}>
              {lines.map((line, lineIndex) => <tspan key={lineIndex} x={x} dy={lineIndex === 0 ? 0 : 14}>{line}</tspan>)}
            </text>
          )
        })}
      </svg>
      <figcaption className="sr-only">
        <ul>
          {axes.map((axis) => <li key={axis.label}>{axis.label}: {axis.value ?? tr("kuzatilmagan")}</li>)}
        </ul>
      </figcaption>
    </figure>
  )
}
