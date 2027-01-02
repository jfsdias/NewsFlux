/**
 * Tells the phone which key its widgets and background refresh use, or that there is none. Only a
 * sign-out that the reader asked for makes it forget what it still has to send: not one by the
 * server, nor the news, on opening or later, that there is still no session.
 */
const followSession = ({ authState, isRefused, read, readerAddressState, send }) => {
  let sent = ""
  let isShared = false
  const update = () => {
    const session = read()
    const readerUrl = readerAddressState.get()
    const key = JSON.stringify([session, readerUrl])
    if (key === sent) {
      return
    }
    sent = key
    if (session) {
      send("setSession", { ...session, readerUrl })
    } else {
      send("clearSession", { keepWaiting: !isShared || isRefused() })
    }
    isShared = Boolean(session)
  }
  authState.subscribe(update)
  readerAddressState.listen(update)
}

export default followSession
