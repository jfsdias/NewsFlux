/**
 * route.fetch keeps its connection and uses it again. Node closes an idle one after 5 seconds, and a
 * request that crosses that close fails with "read ECONNRESET", as one did on a busy runner. The test
 * servers keep theirs for longer than any scenario runs.
 */
const keepConnections = (server) => {
  server.keepAliveTimeout = 240_000
  server.headersTimeout = server.keepAliveTimeout + 1000
  return server
}

export default keepConnections
