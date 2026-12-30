import PlyrPlayer from "@/components/ui/LazyPlyrPlayer"

const EnclosurePlayer = ({ enclosure, poster }) => (
  <div className="enclosure-player">
    <PlyrPlayer
      enclosure={enclosure}
      poster={poster}
      src={enclosure.url}
      style={{ maxWidth: enclosure.kind === "video" ? "100%" : "400px" }}
    />
  </div>
)

export default EnclosurePlayer
