interface DiffViewerProps {
  diff: string
  filename?: string
}

export default function DiffViewer({ diff, filename }: DiffViewerProps) {
  const lines = diff.split('\n')

  return (
    <div className="diff-viewer">
      {filename && <div className="diff-filename">{filename}</div>}
      <div className="diff-body">
        {lines.map((line, i) => {
          let cls = 'diff-line'
          if (line.startsWith('+') && !line.startsWith('+++')) cls += ' diff-add'
          else if (line.startsWith('-') && !line.startsWith('---')) cls += ' diff-remove'
          else if (line.startsWith('@@ ')) cls += ' diff-hunk'
          else cls += ' diff-ctx'
          return <div key={i} className={cls}><code>{line}</code></div>
        })}
      </div>
    </div>
  )
}
