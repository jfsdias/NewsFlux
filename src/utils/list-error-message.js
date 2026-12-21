const LOAD_ERROR_MESSAGE_KEYS = {
  forbidden: "article_list.load_error_forbidden",
  "invalid-response": "article_list.load_error_invalid_response",
  "rate-limited": "article_list.load_error_rate_limited",
  server: "article_list.load_error_server",
  network: "article_list.load_error_network",
}

const listErrorMessage = (category) =>
  LOAD_ERROR_MESSAGE_KEYS[category] ?? "article_list.load_error"

export default listErrorMessage
