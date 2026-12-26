/**
 * Tells the phone about an on/off choice of the reader: at the start, when it changes, and again
 * after the account changes, because the phone forgets it with the account.
 */
const followChoice = ({ authState, read, send, settingsState }) => {
  let sent = null
  const update = () => {
    const on = read()
    if (on !== sent) {
      sent = on
      send(on)
    }
  }
  settingsState.subscribe(update)
  authState.listen(() => {
    sent = null
    update()
  })
}

export default followChoice
