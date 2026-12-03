const ResponsiveCover = ({ children, picture }) => (
  <picture style={{ display: "contents" }}>
    {picture?.sources.map((source, index) => (
      <source key={`${source.srcSet}-${index}`} {...source} />
    ))}
    {children}
  </picture>
)

export default ResponsiveCover
