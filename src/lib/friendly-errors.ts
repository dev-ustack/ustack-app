export interface FriendlyError {
  title: string;
  description: string;
}

/** Presentation only: never changes server attempt limits or transaction outcomes. */
export function getFriendlyError(message: string): FriendlyError {
  const text = message.trim().replace(/^Error:\s*/i, "");
  const attempts = text.match(/(\d+)\s*(?:more\s+)?(?:attempts?|tr(?:y|ies))(?:\(s\))?\s*(?:left|remaining)/i);

  if (/pins?\s*(?:do(?:es)?n['’]t|do not)\s*match|pin mismatch/i.test(text)) {
    return { title: "PINs don’t match", description: "Enter the same PIN in both steps. Please try again." };
  }
  if (/(?:account|pin(?: entry)?)\s+(?:is\s+)?(?:temporarily\s+)?locked|too many (?:incorrect|failed)(?: pin)? attempts|^locked for \d+ min/i.test(text)) {
    const minutes = text.match(/(?:in|for)\s+(\d+)\s*min/i)?.[1];
    return {
      title: "PIN entry temporarily locked",
      description: minutes
        ? `For your security, please try again in ${minutes} minute${minutes === "1" ? "" : "s"}.`
        : "For your security, PIN entry is temporarily locked. Please wait before trying again.",
    };
  }
  if (/(?:incorrect|wrong|invalid)\s*(?:current\s+)?pin/i.test(text)) {
    const remaining = attempts ? Number(attempts[1]) : null;
    return {
      title: "Incorrect PIN",
      description: remaining !== null
        ? remaining === 0
          ? "No attempts remain. Please wait for the security lock to expire."
          : `You have ${remaining} attempt${remaining === 1 ? "" : "s"} remaining. Check your PIN and try again.`
        : "Check your PIN and try again.",
    };
  }
  if (/(?:invalid|expired|incorrect).*(?:code|otp)|(?:code|otp).*(?:invalid|expired|incorrect)/i.test(text)) {
    return { title: "Check your verification code", description: "The code is incorrect or has expired. Enter the latest code or request a new one." };
  }
  if (/too many.*(?:request|code)|rate.?limit/i.test(text)) {
    return { title: "Please wait a moment", description: "You’ve made several requests. Wait a little before trying again." };
  }
  if (/unauthorized|not authenticated|session.*expired|token.*expired/i.test(text)) {
    return { title: "Please sign in again", description: "Your session may have expired. Sign in to continue securely." };
  }
  if (/insufficient|not enough.*(?:balance|funds|sats)/i.test(text)) {
    return { title: "Not enough available balance", description: "Choose a smaller amount or add funds, then try again. Locked funds may not be available." };
  }
  if (/failed to fetch|fetch failed|network|load failed|timed?\s*out|timeout|connection/i.test(text)) {
    return { title: "Connection problem", description: "Check your internet connection. If you submitted a payment, check its status before trying again." };
  }
  if (/value too long|varying\(\d+\)|too (?:long|many characters)/i.test(text)) {
    return { title: "Some details are too long", description: "Shorten the information you entered and try again." };
  }
  if (/email/i.test(text) && /invalid|valid|required|"format"/i.test(text)) {
    return { title: "Check your email address", description: "Enter a valid email address so we can send your verification code." };
  }
  if (/no pin (?:set|configured)/i.test(text)) {
    return { title: "Set up your PIN first", description: "Open Security settings and create a PIN before continuing." };
  }
  if (/server error|internal|postgres|sql|constraint|relation|column|api.?key|stack.?trace|blink|lipila|resend|\b50[0234]\b/i.test(text)) {
    return { title: "We couldn’t complete that request", description: "The service is temporarily unavailable. Check the latest status before trying again." };
  }
  // Retain useful, short validation messages, but never render raw JSON/HTML or
  // long server diagnostics as user-facing copy.
  if (text && text.length <= 220 && !/[<>{}\[\]\n]/.test(text)) {
    return { title: "Please check and try again", description: text };
  }
  return { title: "Something went wrong", description: "We couldn’t complete that request. Please try again shortly." };
}
