import { useLayoutEffect, useState, type RefObject } from 'react'
import Markdown, { type Components } from 'react-markdown'
import { footnote, type Turn } from '../../../shared/chat.ts'
import type { Learned } from '../host.ts'
import { Icon } from '../parts/Icon.tsx'
import { Steps } from '../parts/Steps.tsx'

function Copy({ text }: { text: string }) {
  const [copied, setCopied] = useState(false)
  return (
    <button type="button" className="quiet copy" onClick={() => { void navigator.clipboard.writeText(text).then(() => { setCopied(true); setTimeout(() => setCopied(false), 2000) }) }}>
      <Icon name={copied ? 'check' : 'copy'} size={16} /><span aria-live="polite">{copied ? 'Copied' : 'Copy'}</span>
    </button>
  )
}

export function Turns({ turns, busy, scroller, follow, onLink, onUndo }: {
  turns: Turn[]; busy: boolean; scroller: RefObject<HTMLElement | null>; follow: RefObject<boolean>; onLink(url: string): void; onUndo(turn: number, learned: Learned): void
}) {
  const last = turns.at(-1)
  // Stay at the newest text, unless the user scrolled up to read.
  useLayoutEffect(() => {
    if (follow.current) scroller.current?.scrollTo({ top: scroller.current.scrollHeight })
  }, [turns])
  const components: Components = {
    a: ({ href, children }) => <a href={href} title={href} onClick={(event) => { event.preventDefault(); if (href?.startsWith('https://')) onLink(href) }}>{children}</a>,
    // Loading a picture would tell its server that this chat exists.
    img: ({ alt }) => <em>[Picture: {alt || 'no description'}]</em>,
  }
  return (
    <div className="turns">
      {turns.map((turn) => {
        const writing = busy && turn === last
        return (
          <article key={turn.id}>
            <p className="question">{turn.question}</p>
            <div className="reply" data-testid="reply" aria-busy={writing}>
              {turn.thought.trim() && (
                <details>
                  <summary>{writing && !turn.answer ? 'Thinking' : 'Thoughts'}</summary>
                  <p>{turn.thought.trim()}</p>
                </details>
              )}
              {writing && !turn.answer && !turn.thought && <p className="waiting"><span className="dots" aria-hidden="true"><i /><i /><i /></span>Reading your message</p>}
              <Steps steps={turn.steps} />
              <div className="answer"><Markdown components={components}>{turn.answer}</Markdown></div>
              {turn.learned.map((learned) => (
                <p key={learned.memory.id} className="learned"><Icon name="memory" size={16} />Saved to memory: "{learned.memory.text}" <button type="button" className="quiet" onClick={() => onUndo(turn.id, learned)}>Undo</button></p>
              ))}
              {turn.error && <p role="alert" className="callout problem"><Icon name="alert" />{turn.error} Send your message again to retry.</p>}
              {!writing && (footnote(turn) || turn.answer.trim()) && (
                <div className="reply-foot">{turn.answer.trim() && <Copy text={turn.answer} />}{footnote(turn) && <p className="footnote" data-testid="footnote">{footnote(turn)}</p>}</div>
              )}
            </div>
          </article>
        )
      })}
    </div>
  )
}
