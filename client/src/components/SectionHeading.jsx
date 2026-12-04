function SectionHeading({ eyebrow, title, description, id, light = false, centered = false }) {
  const classes = ['section-heading', light && 'section-heading-light', centered && 'section-heading-centered']
    .filter(Boolean)
    .join(' ')

  return (
    <div className={classes} data-reveal>
      <span className={`eyebrow ${light ? 'eyebrow-light' : 'eyebrow-dark'}`}>
        <span className="eyebrow-mark" /> {eyebrow}
      </span>
      <h2 id={id}>{title}</h2>
      {description && <p>{description}</p>}
    </div>
  )
}

export default SectionHeading