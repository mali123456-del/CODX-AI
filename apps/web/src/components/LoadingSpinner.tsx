export default function LoadingSpinner({ size = 'md', label }: { size?: 'sm' | 'md' | 'lg'; label?: string }) {
  return (
    <div className={`spinner-wrap spinner-${size}`} role="status" aria-label={label ?? 'Loading'}>
      <div className="spinner" />
      {label && <span className="spinner-label">{label}</span>}
    </div>
  )
}
