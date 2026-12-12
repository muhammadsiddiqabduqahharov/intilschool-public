// One inactivity rule for the server and the browser.

/** A session nobody has used for this long is closed. */
export const SESSION_IDLE_MINUTES = 60
/** Hard limit regardless of activity. */
export const SESSION_MAX_DAYS = 7
/** The server extends the idle window at most this often, to spare the database a write per request. */
export const SESSION_TOUCH_SECONDS = 60
/** Automatic refreshes (polling) send this header: they must not count as a person being active. */
export const BACKGROUND_REQUEST_HEADER = "x-intilschool-background"
/** The browser warns this long before the idle limit. */
export const IDLE_WARNING_SECONDS = 120
