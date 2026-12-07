import FeedSourceMark from "@/components/ui/FeedSourceMark"

const HomeSourceChip = ({ feed, name }) => (
  <span className="home-essentials-chip">
    <FeedSourceMark className="home-essentials-chip-mark" feed={feed} size={16} />
    <span className="home-essentials-chip-name">{name}</span>
  </span>
)

export default HomeSourceChip
