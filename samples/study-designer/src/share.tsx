import { useRef, useState } from 'react'

interface Content {
  report: () => { markdown: string; html: string }
  code: () => string
}

export function Share({ content }: { content: Content | undefined }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [message, setMessage] = useState('')
  const [format, setFormat] = useState<'code' | 'markdown' | 'html'>('code')

  async function copyReport() {
    if (!content) return
    const { markdown, html } = content.report()
    try {
      const item = new ClipboardItem({
        'text/plain': new Blob([markdown], { type: 'text/plain' }),
        'text/html': new Blob([html], { type: 'text/html' }),
      })
      await navigator.clipboard.write([item])
      setMessage('Report copied.')
    } catch {
      // A static host may not have clipboard permission. Keep both formats available for manual copying.
      setFormat('markdown')
      dialog.current?.showModal()
    }
  }

  async function copyText(value: string) {
    try {
      await navigator.clipboard.writeText(value)
      setMessage('Copied.')
    } catch {
      setMessage('Select the text and copy it with your keyboard.')
    }
  }

  const code = format === 'code'
  const text = content ? (code ? content.code() : content.report()[format]) : ''
  return (
    <div className="actions">
      <span role="status">{message}</span>
      <button
        type="button"
        disabled={!content}
        onClick={() => {
          setFormat('code')
          setMessage('')
          dialog.current?.showModal()
        }}
      >
        Show code
      </button>
      <button
        type="button"
        className="primary"
        disabled={!content}
        onClick={() => {
          void copyReport()
        }}
      >
        Copy report
      </button>
      <dialog ref={dialog} aria-labelledby="share-title" onClose={() => setMessage('')}>
        <div className="heading">
          <h2 id="share-title">{code ? 'TypeScript example' : 'Copy the report'}</h2>
          <button type="button" onClick={() => dialog.current?.close()}>
            Close
          </button>
        </div>
        {code ? (
          <p>
            After building the workspace, save this as <code>samples/study-designer/example.mts</code> and run
            <code> node samples/study-designer/example.mts</code> from the repository root.
          </p>
        ) : (
          <p>Automatic copying is unavailable. Select a format and copy the text below.</p>
        )}
        {!code && (
          <select
            aria-label="Report format"
            value={format}
            onChange={(e) => setFormat(e.target.value === 'html' ? 'html' : 'markdown')}
          >
            <option value="markdown">Markdown</option>
            <option value="html">HTML</option>
          </select>
        )}
        <textarea
          aria-label={code ? 'TypeScript' : 'Report'}
          readOnly
          value={text}
          onFocus={(event) => event.target.select()}
        />
        <div className="heading">
          <span role="status">{message}</span>
          <button
            className="primary"
            type="button"
            onClick={() => {
              void copyText(text)
            }}
          >
            {code ? 'Copy code' : 'Copy text'}
          </button>
        </div>
      </dialog>
    </div>
  )
}
