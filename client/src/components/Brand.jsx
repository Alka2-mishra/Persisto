import { PanelsTopLeft } from 'lucide-react'

function Brand() {
  return (
    <a className="brand" href="#top" aria-label="Persisto home">
      <span className="brand-mark"><PanelsTopLeft size={18} strokeWidth={2} aria-hidden="true" /></span>
      <span>Persisto</span>
    </a>
  )
}

export default Brand