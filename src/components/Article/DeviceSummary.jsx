import deviceSummaryBlocks from "@/utils/device-summary"

/** What the phone's own AI wrote, or has written so far: plain text, never HTML. */
const DeviceSummary = ({ name, polyglot, text, writing }) => (
  <div className="article-intelligence-summary__result" data-testid="device-summary-result">
    <h2>{polyglot.t("article_intelligence.summary")}</h2>
    {deviceSummaryBlocks(text).map((block, index) =>
      block.type === "points" ? (
        <ul key={index}>
          {block.items.map((item, position) => (
            <li key={position}>{item}</li>
          ))}
        </ul>
      ) : (
        <p key={index}>{block.text}</p>
      ),
    )}
    {!writing && (
      <p className="article-intelligence-summary__meta">
        {polyglot.t("article_intelligence.device_provenance", { name })}
      </p>
    )}
  </div>
)

export default DeviceSummary
