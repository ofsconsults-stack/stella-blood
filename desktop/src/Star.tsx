export type Mood = 'idle' | 'loading' | 'thinking' | 'writing'

/** Stella's star. The violet half is thought, the green half is speech. */
export function Star({ mood = 'idle', size = 24 }: { mood?: Mood; size?: number }) {
  return (
    <svg className="star" data-mood={mood} width={size} height={size} viewBox="0 0 100 100" aria-hidden="true">
      <g className="star-think">
        <path className="lit" d="M48 4 37 37 4 50h44z" />
        <path className="shade" d="M48 96 37 63 4 50h44z" />
      </g>
      <g className="star-speak">
        <path className="lit" d="M52 4l11 33 33 13H52z" />
        <path className="shade" d="M52 96l11-33 33-13H52z" />
      </g>
    </svg>
  )
}
