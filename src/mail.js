// Swap send() for a real mail provider before going live.
async function send(to, subject, text, headers = {}) {
  console.log(`\n--- mail to ${to}: ${subject}`, headers, `\n${text}\n`)
}

export const sendVerification = (email, link) => send(email, 'Verify your email', link)
export const sendConfirmAlert = (email, link) => send(email, 'Confirm your job alert', link)
export const sendReminder = (email, title, link) => send(email, `"${title}" expires soon`, link)
export const sendDigest = (email, text, unsubscribe) => send(email, 'New jobs for you', `${text}\n\nUnsubscribe: ${unsubscribe}`,
  { 'List-Unsubscribe': `<${unsubscribe}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' })
