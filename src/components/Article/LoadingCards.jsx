import { Card, Skeleton } from "@arco-design/web-react"

import "./LoadingCards.css"

const LoadingCard = () => (
  <Card className="card-style" cover={null}>
    <Card.Meta description={<Skeleton animation loading text={{ rows: 3, width: 150 }} />} />
  </Card>
)

// Same geometry as the compact article row: source line, three title lines and a 76px thumbnail.
const LoadingCompactRows = () => (
  <div aria-busy="true" className="compact-loading-rows">
    {Array.from({ length: 7 }, (_, index) => (
      <div key={index} className="compact-loading-row">
        <div className="compact-loading-copy">
          <Skeleton animation text={{ rows: 4, width: ["40%", "100%", "92%", "60%"] }} />
        </div>
        <div className="compact-loading-thumb" />
      </div>
    ))}
  </div>
)

const LoadingListRows = () => (
  <div aria-busy="true" className="list-loading-rows">
    {Array.from({ length: 8 }, (_, index) => (
      <div key={index} className="list-loading-row">
        <Skeleton animation text={{ rows: 1, width: "100%" }} />
      </div>
    ))}
  </div>
)

const LoadingCardGrid = ({ columnCount }) => (
  <div className="grid-card-loading-box">
    <div
      aria-busy="true"
      className="grid-card-loading-grid"
      style={{ "--article-card-grid-columns": columnCount }}
    >
      {Array.from({ length: columnCount * 2 }, (_, index) => (
        <div key={index} className="grid-card-loading-item">
          <div className="grid-card-loading-media">
            <Skeleton animation image text={false} />
          </div>
          <div className="grid-card-loading-copy">
            <Skeleton animation text={{ rows: 3, width: ["45%", "100%", "70%"] }} />
          </div>
        </div>
      ))}
    </div>
  </div>
)

const LoadingCards = ({ cardColumnCount = 1, compact = false, layout = "column", loading }) => {
  if (!loading) {
    return null
  }

  if (compact) {
    return <LoadingCompactRows />
  }

  if (layout === "card") {
    return <LoadingCardGrid columnCount={cardColumnCount} />
  }

  if (layout === "list") {
    return <LoadingListRows />
  }

  return Array.from({ length: 4 }, (_, index) => <LoadingCard key={index} />)
}

export default LoadingCards
